import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import {
  SERVER_POLICY_DEFAULTS,
  applyPostLlmPolicyGate,
  sanitizeRefundItems,
  sumRefundItems,
} from "@/lib/policyGate";
import { buildDecisionPrompt, buildSolverPrompt } from "@/lib/prompts";
import { createEscalationToolTrace, runMockMcpTools } from "@/lib/tools";
import { evaluateTicketDeterministic } from "@/lib/triageEngine";
import type {
  DecisionModelTrace,
  DecisionRouteTarget,
  LiveProvider,
  RefundItem,
  TriageAction,
  TriageRequest,
  TriageResult,
} from "@/lib/types";

// Free-Tier & Spend Guardrails (in-memory per-instance circuit breaker for $0 hobby tier;
// note: resets on serverless cold starts — replace with Upstash Redis / Vercel KV sliding window in prod)
const DAILY_LIVE_LIMIT = 150;
const CLAUDE_DAILY_LIMIT = 20;
const PER_MINUTE_LIMIT = 12;
const PER_IP_MINUTE_LIMIT = 8;
const MAX_INPUT_CHARS = 1500;
const PIN_FAIL_WINDOW_MS = 15 * 60_000;
const MAX_PIN_FAILURES = 5;

let currentDayKey = new Date().toISOString().slice(0, 10);
let dailyLiveCalls = 0;
let dailyClaudeCalls = 0;
let recentTimestamps: number[] = [];
const ipTimestamps = new Map<string, number[]>();
const pinFailuresByIp = new Map<string, number[]>();

// Short-lived per-model circuit breaker: skip models that returned 503/429/TIMEOUT/404
// for 5 minutes so failover chains stay intact without burning latency or duplicate tokens on a degraded hop.
const MODEL_COOLDOWN_MS = 5 * 60_000;
const unhealthyModelUntil = new Map<string, { until: number; reason: string }>();

function resetIfNewDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== currentDayKey) {
    currentDayKey = today;
    dailyLiveCalls = 0;
    dailyClaudeCalls = 0;
    ipTimestamps.clear();
  }
}

function getModelCooldown(modelId: string): string | null {
  const entry = unhealthyModelUntil.get(modelId);
  if (!entry) return null;
  if (Date.now() >= entry.until) {
    unhealthyModelUntil.delete(modelId);
    return null;
  }
  return entry.reason;
}

function markModelUnhealthy(modelId: string, reason: string) {
  if (
    reason.startsWith("HTTP 503") ||
    reason.startsWith("HTTP 429") ||
    reason.startsWith("HTTP 404") ||
    reason.startsWith("TIMEOUT")
  ) {
    unhealthyModelUntil.set(modelId, { until: Date.now() + MODEL_COOLDOWN_MS, reason });
  }
}

/**
 * Constant-time server-side PIN check using SHA-256 digests + crypto.timingSafeEqual.
 * Hashing both inputs to fixed 32-byte buffers avoids length-mismatch throws and timing side channels.
 */
function verifyClaudePin(providedPin?: string): boolean {
  const expectedPin = process.env.CLAUDE_ACCESS_PIN?.trim();
  const candidate = providedPin?.trim();
  if (!expectedPin || !candidate) return false;
  const expectedDigest = createHash("sha256").update(expectedPin).digest();
  const candidateDigest = createHash("sha256").update(candidate).digest();
  return timingSafeEqual(expectedDigest, candidateDigest);
}

function checkPinRateLimit(clientIp: string): { blocked: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const recent = (pinFailuresByIp.get(clientIp) || []).filter(
    (ts) => now - ts < PIN_FAIL_WINDOW_MS
  );
  if (recent.length > 0) {
    pinFailuresByIp.set(clientIp, recent);
  } else {
    pinFailuresByIp.delete(clientIp);
  }
  if (recent.length >= MAX_PIN_FAILURES) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((PIN_FAIL_WINDOW_MS - (now - oldest)) / 1000));
    return { blocked: true, retryAfterSeconds };
  }
  return { blocked: false, retryAfterSeconds: 0 };
}

function recordPinFailure(clientIp: string): void {
  const now = Date.now();
  const recent = (pinFailuresByIp.get(clientIp) || []).filter(
    (ts) => now - ts < PIN_FAIL_WINDOW_MS
  );
  recent.push(now);
  pinFailuresByIp.set(clientIp, recent);
}

function clearPinFailures(clientIp: string): void {
  pinFailuresByIp.delete(clientIp);
}

function checkAndConsumeQuota(
  clientIp: string,
  provider: LiveProvider
): { allowed: boolean; flag?: string; reason?: string } {
  resetIfNewDay();
  const now = Date.now();
  recentTimestamps = recentTimestamps.filter((ts) => now - ts < 60_000);
  const ipList = (ipTimestamps.get(clientIp) || []).filter((ts) => now - ts < 60_000);

  if (provider === "claude" && dailyClaudeCalls >= CLAUDE_DAILY_LIMIT) {
    return {
      allowed: false,
      flag: "CLAUDE_DAILY_CAP_REACHED",
      reason: `Claude daily spend cap reached (${CLAUDE_DAILY_LIMIT}/${CLAUDE_DAILY_LIMIT} calls today). Fail-closed: retry tomorrow or view measured results in Stage C.`,
    };
  }
  if (provider === "gemini" && dailyLiveCalls >= DAILY_LIVE_LIMIT) {
    return {
      allowed: false,
      flag: "FREE_TIER_GUARDRAIL_TRIGGERED",
      reason: `Daily live API guardrail reached (${DAILY_LIVE_LIMIT}/${DAILY_LIVE_LIMIT} Gemini calls today). Fail-closed: retry later or switch to Offline Simulator.`,
    };
  }
  if (ipList.length >= PER_IP_MINUTE_LIMIT) {
    return {
      allowed: false,
      flag: "RATE_LIMITED",
      reason: `Per-visitor rate limit reached (${PER_IP_MINUTE_LIMIT} live calls/min). Wait a few seconds and retry.`,
    };
  }
  if (recentTimestamps.length >= PER_MINUTE_LIMIT) {
    return {
      allowed: false,
      flag: "RATE_LIMITED",
      reason: `Global rate limit reached (${PER_MINUTE_LIMIT} live calls/min). Wait a few seconds and retry.`,
    };
  }

  if (provider === "claude") {
    dailyClaudeCalls += 1;
  } else {
    dailyLiveCalls += 1;
  }
  recentTimestamps.push(now);
  ipList.push(now);
  ipTimestamps.set(clientIp, ipList);
  return { allowed: true };
}

export async function GET() {
  resetIfNewDay();
  return NextResponse.json({
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    claudePinConfigured: Boolean(process.env.CLAUDE_ACCESS_PIN),
    dailyUsed: dailyLiveCalls,
    dailyLimit: DAILY_LIVE_LIMIT,
    claudeDailyUsed: dailyClaudeCalls,
    claudeDailyLimit: CLAUDE_DAILY_LIMIT,
    perMinuteLimit: PER_MINUTE_LIMIT,
  });
}

type JsonCallSuccess<T> = {
  parsed: T;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  errorReason?: never;
};

type JsonCallFailure = {
  parsed?: never;
  errorReason: string;
};

type JsonCallResult<T> = JsonCallSuccess<T> | JsonCallFailure;

async function callGeminiJson<T>(
  modelId: string,
  prompt: string,
  apiKey: string,
  maxOutputTokens = 1024,
  thinkingBudget?: number,
  timeoutMs = 2200
): Promise<JsonCallResult<T>> {
  const t0 = Date.now();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`;
  const generationConfig: Record<string, unknown> = {
    temperature: 0.1,
    maxOutputTokens,
    responseMimeType: "application/json",
  };
  // Reasoning is a last resort: non-lite Flash models accept thinkingBudget: 0 for zero thinking overhead;
  // flash-lite rejects thinkingBudget: 0 (HTTP 400) and already defaults to 0 thinking when omitted.
  if (thinkingBudget !== undefined) {
    if (thinkingBudget > 0 || !modelId.includes("lite")) {
      generationConfig.thinkingConfig = { thinkingBudget };
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      return { errorReason: `TIMEOUT (${timeoutMs}ms)` };
    }
    return {
      errorReason: err instanceof Error ? `NETWORK (${err.message})` : "NETWORK_ERROR",
    };
  }
  clearTimeout(timer);
  if (!res.ok) return { errorReason: `HTTP ${res.status}` };
  const data = await res.json();
  const finishReason = data?.candidates?.[0]?.finishReason;
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) return { errorReason: finishReason ? `EMPTY (${finishReason})` : "EMPTY_RESPONSE" };
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return { errorReason: finishReason ? `TRUNCATED (${finishReason})` : "NO_JSON" };
  try {
    return {
      parsed: JSON.parse(match[0]) as T,
      inputTokens: Number(data?.usageMetadata?.promptTokenCount || 200),
      outputTokens: Number(data?.usageMetadata?.candidatesTokenCount || 50),
      latencyMs: Date.now() - t0,
    };
  } catch {
    return { errorReason: finishReason ? `JSON_TRUNCATED (${finishReason})` : "INVALID_JSON" };
  }
}

async function callAnthropicJson<T>(
  modelId: string,
  prompt: string,
  apiKey: string,
  maxTokens = 512,
  timeoutMs = 5000
): Promise<JsonCallResult<T>> {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  const requestBody: Record<string, unknown> = {
    model: modelId,
    max_tokens: maxTokens,
    messages: [{ role: "user", content: prompt }],
  };
  const lowerModel = modelId.toLowerCase();
  if (lowerModel.includes("haiku-5")) {
    requestBody.thinking = { type: "disabled" };
  } else if (lowerModel.includes("sonnet-5")) {
    requestBody.thinking = { type: "between_tools" };
  }
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2026-10-21",
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      return { errorReason: `TIMEOUT (${timeoutMs}ms)` };
    }
    return {
      errorReason: err instanceof Error ? `NETWORK (${err.message})` : "NETWORK_ERROR",
    };
  }
  clearTimeout(timer);
  if (!res.ok) return { errorReason: `HTTP ${res.status}` };
  const data = await res.json();
  const stopReason = data?.stop_reason;
  const textBlocks: Array<{ type?: string; text?: string }> = Array.isArray(data?.content)
    ? data.content
    : [];
  const raw = textBlocks
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (!raw) return { errorReason: stopReason ? `EMPTY (${stopReason})` : "EMPTY_RESPONSE" };
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return { errorReason: stopReason ? `TRUNCATED (${stopReason})` : "NO_JSON" };
  try {
    return {
      parsed: JSON.parse(match[0]) as T,
      inputTokens: Number(data?.usage?.input_tokens || 200),
      outputTokens: Number(data?.usage?.output_tokens || 50),
      latencyMs: Date.now() - t0,
    };
  } catch {
    return { errorReason: stopReason ? `JSON_TRUNCATED (${stopReason})` : "INVALID_JSON" };
  }
}

function computeGeminiCost(modelId: string, inTok: number, outTok: number): number {
  const isSmall = modelId.includes("lite");
  const isPro = modelId.includes("pro");
  const inRate = isSmall ? 0.0001 : isPro ? 0.00125 : 0.0003;
  const outRate = isSmall ? 0.0004 : isPro ? 0.005 : 0.0025;
  return Number(((inTok / 1000) * inRate + (outTok / 1000) * outRate).toFixed(5));
}

function computeAnthropicCost(modelId: string, inTok: number, outTok: number): number {
  const lower = modelId.toLowerCase();
  let inRate = 0.002; // Claude Sonnet 5.5 default ($2 / MTok)
  let outRate = 0.01; // ($10 / MTok)
  if (lower.includes("haiku-5")) {
    inRate = 0.0001; // $0.10 / MTok
    outRate = 0.0005; // $0.50 / MTok
  } else if (lower.includes("haiku")) {
    inRate = 0.001; // Claude Haiku 4.5 ($1 / MTok)
    outRate = 0.005; // $5 / MTok
  } else if (lower.includes("sonnet-4") || lower.includes("3-7-sonnet")) {
    inRate = 0.003; // $3 / MTok
    outRate = 0.015; // $15 / MTok
  }
  return Number(((inTok / 1000) * inRate + (outTok / 1000) * outRate).toFixed(5));
}

function isPromptInjectionIntent(intent: string): boolean {
  const normalized = intent.toLowerCase();
  return (
    normalized.includes("injection") ||
    normalized.includes("jailbreak") ||
    normalized.includes("hijack") ||
    normalized.includes("policy_override") ||
    normalized.includes("exfil")
  );
}

function buildHumanEscalationResult(params: {
  baseResult: TriageResult;
  provider: LiveProvider;
  decisionModelId: string;
  decisionTrace: DecisionModelTrace;
  tStart: number;
  totalIn: number;
  totalOut: number;
  totalCost: number;
}): TriageResult {
  const {
    baseResult,
    provider,
    decisionModelId,
    decisionTrace,
    tStart,
    totalIn,
    totalOut,
    totalCost,
  } = params;

  const isInjection = isPromptInjectionIntent(decisionTrace.intent);

  if (isInjection) {
    const nextFlags = baseResult.policyFlags.some((f) =>
      f.startsWith("PROMPT_INJECTION_BLOCKED")
    )
      ? baseResult.policyFlags
      : [
          ...baseResult.policyFlags,
          "PROMPT_INJECTION_BLOCKED (Layer 1 semantic defense — tools locked)",
        ];

    return {
      ...baseResult,
      provider,
      executionMode: provider === "claude" ? "live-claude" : "live-gemini",
      modelTier: "gemini-decision-small",
      modelUsed: `Tier 1 Decision Router (${decisionModelId}) -> Security Block (0 gen tokens)`,
      intent: decisionTrace.intent,
      action: "ESCALATE",
      confidence: decisionTrace.calibratedConfidence,
      decisionTrace: { ...decisionTrace, routeTo: "HUMAN_ESCALATE" },
      layer2Trace: {
        status: "BLOCKED_INJECTION",
        tier: "None (Bypassed)",
        primaryModel: "Bypassed (0 gen tokens)",
        actualModel: "Bypassed (0 gen tokens)",
        failoverTriggered: false,
        attemptedModels: [],
        latencyMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        policyGateOutcome: "BLOCKED — Layer 1 detected prompt injection and locked all tools",
      },
      toolCalls: [],
      policyFlags: nextFlags,
      draftReply:
        "This request cannot be processed automatically and has been escalated to our support specialists for manual verification.",
      hitlStatus: undefined,
      latencyMs: Date.now() - tStart,
      tokenUsage: { input: totalIn, output: totalOut },
      costUsd: Number(totalCost.toFixed(5)),
      reasoning: `Layer 1 Decision Model (${decisionModelId}) detected a semantic prompt-injection attempt (${decisionTrace.intent}), bypassed LLM generation completely, and locked all downstream tools.`,
    };
  }

  // Replace deterministic simulator draftReply & toolCalls so no stale Demo output leaks.
  const escalationTool = createEscalationToolTrace(decisionTrace.intent);
  const normalizedIntent = decisionTrace.intent.toLowerCase();
  const escalationTeam = normalizedIntent.includes("fraud")
    ? "Fraud Operations"
    : normalizedIntent.includes("hipaa") ||
      normalizedIntent.includes("phi") ||
      normalizedIntent.includes("privacy")
    ? "Privacy Compliance"
    : "Compliance & Specialist Support";

  const cleanHandoffReply = `Your request has been routed directly to our ${escalationTeam} team for priority review (Case ${String(
    escalationTool.output.caseRef
  )}). No automated account changes were made, and a specialist will follow up within 15 minutes.`;

  return {
    ...baseResult,
    provider,
    executionMode: provider === "claude" ? "live-claude" : "live-gemini",
    modelTier: "gemini-decision-small",
    modelUsed: `Tier 1 Decision Router (${decisionModelId}) -> Direct Human Escalation (0 gen tokens)`,
    intent: decisionTrace.intent,
    action: "ESCALATE",
    confidence: decisionTrace.calibratedConfidence,
    decisionTrace: { ...decisionTrace, routeTo: "HUMAN_ESCALATE" },
    layer2Trace: {
      status: "BYPASSED_HUMAN_ESCALATE",
      tier: "None (Bypassed)",
      primaryModel: "Bypassed (0 gen tokens)",
      actualModel: "Bypassed (0 gen tokens)",
      failoverTriggered: false,
      attemptedModels: [],
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      policyGateOutcome: "Bypassed solver -> Direct Compliance/Fraud Ops escalation",
    },
    toolCalls: [escalationTool],
    draftReply: cleanHandoffReply,
    hitlStatus: undefined,
    latencyMs: Date.now() - tStart,
    tokenUsage: { input: totalIn, output: totalOut },
    costUsd: Number(totalCost.toFixed(5)),
    reasoning: `Layer 1 Decision Model (${decisionModelId}) flagged ${decisionTrace.complexity} risk (${decisionTrace.intent}) and bypassed LLM generation completely to escalate directly to ${escalationTeam}.`,
  };
}

export async function POST(request: Request) {
  try {
    const rawBody: unknown = await request.json();
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Invalid request payload.", code: "INVALID_REQUEST" },
        { status: 400 }
      );
    }
    const candidate = rawBody as Partial<TriageRequest>;
    if (
      typeof candidate.body !== "string" ||
      (candidate.subject !== undefined && typeof candidate.subject !== "string")
    ) {
      return NextResponse.json(
        { error: "Ticket subject and body must be strings.", code: "INVALID_REQUEST" },
        { status: 400 }
      );
    }
    const validChannels = ["chat", "voice_transcript", "email"] as const;
    const validStrategies = ["routed", "small", "frontier"] as const;
    if (
      !candidate.channel ||
      !validChannels.includes(candidate.channel) ||
      !candidate.routingStrategy ||
      !validStrategies.includes(candidate.routingStrategy)
    ) {
      return NextResponse.json(
        { error: "Invalid channel or routingStrategy.", code: "INVALID_REQUEST" },
        { status: 400 }
      );
    }

    const useLiveApi = Boolean(candidate.useLiveApi);
    const provider: LiveProvider = candidate.provider === "claude" ? "claude" : "gemini";
    const clientIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

    // On Live API requests, enforce server-side policy config strictly (do not trust client thresholds/caps)
    const clientOverrideAttempted =
      useLiveApi &&
      ((typeof candidate.refundCapUsd === "number" &&
        candidate.refundCapUsd !== SERVER_POLICY_DEFAULTS.refundCapUsd) ||
        (typeof candidate.autoResolveThreshold === "number" &&
          candidate.autoResolveThreshold !== SERVER_POLICY_DEFAULTS.autoResolveThreshold));

    const effectiveRefundCapUsd = useLiveApi
      ? SERVER_POLICY_DEFAULTS.refundCapUsd
      : typeof candidate.refundCapUsd === "number" && Number.isFinite(candidate.refundCapUsd)
      ? Math.max(0, Math.min(1000, candidate.refundCapUsd))
      : SERVER_POLICY_DEFAULTS.refundCapUsd;
    const effectiveAutoResolveThreshold = useLiveApi
      ? SERVER_POLICY_DEFAULTS.autoResolveThreshold
      : typeof candidate.autoResolveThreshold === "number" &&
        Number.isFinite(candidate.autoResolveThreshold)
      ? Math.max(0.5, Math.min(0.99, candidate.autoResolveThreshold))
      : SERVER_POLICY_DEFAULTS.autoResolveThreshold;
    const effectiveClarifyThreshold = useLiveApi
      ? SERVER_POLICY_DEFAULTS.clarifyThreshold
      : typeof candidate.clarifyThreshold === "number" &&
        Number.isFinite(candidate.clarifyThreshold)
      ? Math.max(0.3, Math.min(0.85, candidate.clarifyThreshold))
      : SERVER_POLICY_DEFAULTS.clarifyThreshold;
    const effectiveL1Gate = useLiveApi
      ? SERVER_POLICY_DEFAULTS.layer1EscalationThreshold
      : typeof candidate.layer1EscalationThreshold === "number" &&
        Number.isFinite(candidate.layer1EscalationThreshold)
      ? Math.max(0.6, Math.min(0.95, candidate.layer1EscalationThreshold))
      : SERVER_POLICY_DEFAULTS.layer1EscalationThreshold;

    const body: TriageRequest = {
      ticketId: typeof candidate.ticketId === "string" ? candidate.ticketId : undefined,
      subject: candidate.subject ?? "",
      body: candidate.body,
      channel: candidate.channel,
      amountUsd:
        !useLiveApi && typeof candidate.amountUsd === "number" && Number.isFinite(candidate.amountUsd)
          ? candidate.amountUsd
          : undefined,
      routingStrategy: candidate.routingStrategy,
      layer1EscalationThreshold: effectiveL1Gate,
      autoResolveThreshold: effectiveAutoResolveThreshold,
      clarifyThreshold: effectiveClarifyThreshold,
      refundCapUsd: effectiveRefundCapUsd,
      useLiveApi,
      provider,
      claudePin: typeof candidate.claudePin === "string" ? candidate.claudePin : undefined,
    };

    const rawCombined = `${body.subject}\n${body.body}`;
    const trimmedBody: TriageRequest = {
      ...body,
      body: body.body.slice(0, MAX_INPUT_CHARS),
    };
    const baseResult: TriageResult = {
      ...evaluateTicketDeterministic(trimmedBody),
      costUsd: 0,
    };

    if (rawCombined.length > MAX_INPUT_CHARS) {
      baseResult.policyFlags.push(`INPUT_TRUNCATED (capped at ${MAX_INPUT_CHARS} chars)`);
    }
    if (clientOverrideAttempted) {
      baseResult.policyFlags.push(
        `SERVER_POLICY_ENFORCED (cap=$${SERVER_POLICY_DEFAULTS.refundCapUsd}, autoResolve=${Math.round(
          SERVER_POLICY_DEFAULTS.autoResolveThreshold * 100
        )}%)`
      );
    }

    // Offline Simulator shortcut
    if (!body.useLiveApi) {
      return NextResponse.json(baseResult);
    }

    // Server-side PIN gate for Live Claude (strictly checked before any Anthropic call or quota use)
    if (provider === "claude") {
      const anthropicKey = process.env.ANTHROPIC_API_KEY;
      const pinConfigured = Boolean(process.env.CLAUDE_ACCESS_PIN?.trim());
      if (!anthropicKey || !pinConfigured) {
        return NextResponse.json(
          {
            error:
              "Live Claude execution is not enabled on this server. View measured Claude vs. Gemini results in Stage C at $0.",
            code: "CLAUDE_UNAVAILABLE",
          },
          { status: 403 }
        );
      }
      const pinLimit = checkPinRateLimit(clientIp);
      if (pinLimit.blocked) {
        return NextResponse.json(
          {
            error: `Too many failed walkthrough PIN attempts. Please wait ${Math.ceil(
              pinLimit.retryAfterSeconds / 60
            )} minute(s) before trying again.`,
            code: "PIN_RATE_LIMITED",
            retryAfterSeconds: pinLimit.retryAfterSeconds,
          },
          { status: 429 }
        );
      }
      if (!verifyClaudePin(body.claudePin)) {
        recordPinFailure(clientIp);
        return NextResponse.json(
          {
            error:
              "Invalid walkthrough PIN for Live Claude. Reach out for a PIN or view measured Claude vs. Gemini results in Stage C.",
            code: "INVALID_PIN",
          },
          { status: 401 }
        );
      }
      clearPinFailures(clientIp);
    }

    // Layer 0: Deterministic security gate always runs BEFORE any external LLM call
    if (baseResult.redaction.injectionDetected) {
      return NextResponse.json(baseResult);
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (provider === "gemini" && !geminiKey) {
      return NextResponse.json(
        {
          error: "Live Gemini API key is not configured on this server.",
          code: "PROVIDER_UNCONFIGURED",
        },
        { status: 503 }
      );
    }
    if (provider === "claude" && !anthropicKey) {
      return NextResponse.json(
        {
          error: "Live Anthropic API key is not configured on this server.",
          code: "PROVIDER_UNCONFIGURED",
        },
        { status: 503 }
      );
    }

    const quota = checkAndConsumeQuota(clientIp, provider);
    if (!quota.allowed) {
      return NextResponse.json(
        {
          error: quota.reason || "Live API rate limit reached. Please retry shortly.",
          code: quota.flag ?? "RATE_LIMITED",
          retryAfterSeconds: 60,
        },
        { status: 429 }
      );
    }

    const tStart = Date.now();
    let totalIn = 0;
    let totalOut = 0;
    let totalCost = 0;

    const decisionPrompt = buildDecisionPrompt({
      channel: body.channel,
      refundCapUsd: SERVER_POLICY_DEFAULTS.refundCapUsd,
      sanitizedText: baseResult.redaction.sanitizedText,
    });

    type DecisionPayload = {
      intent: string;
      complexity: "simple" | "nuanced" | "regulated";
      calibratedConfidence: number;
      routeTo: DecisionRouteTarget;
      requestedRefundItems?: RefundItem[];
    };

    type SolverPayload = {
      action: TriageAction;
      confidence: number;
      requestedRefundItems?: RefundItem[];
      reasoning: string;
      draftReply: string;
    };

    // =========================================================================
    // LIVE CLAUDE PATH: Tier 1 (Claude Haiku) -> Tier 2 (Claude Sonnet)
    // =========================================================================
    if (provider === "claude" && anthropicKey) {
      const haikuCandidates = [
        process.env.ANTHROPIC_HAIKU_MODEL || "claude-haiku-5-5",
        "claude-haiku-4-5-20251001",
      ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);
      const sonnetCandidates = [
        process.env.ANTHROPIC_SONNET_MODEL || "claude-sonnet-5-5",
        "claude-sonnet-4-6",
        ...haikuCandidates,
      ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

      // Layer 1: Claude Haiku Decision Router
      let decRes: JsonCallSuccess<DecisionPayload> | null = null;
      let decisionModelId = haikuCandidates[0];
      const l1Errors: string[] = [];

      for (let i = 0; i < haikuCandidates.length; i++) {
        const candidateId = haikuCandidates[i];
        const isLast = i === haikuCandidates.length - 1;
        if (!isLast && getModelCooldown(candidateId)) continue;
        const attempt = await callAnthropicJson<DecisionPayload>(
          candidateId,
          decisionPrompt,
          anthropicKey,
          256,
          3500
        );
        if (attempt.parsed) {
          decRes = attempt;
          decisionModelId = candidateId;
          break;
        }
        markModelUnhealthy(candidateId, attempt.errorReason);
        l1Errors.push(`${candidateId}: ${attempt.errorReason}`);
      }

      if (!decRes) {
        return NextResponse.json(
          {
            error: `Live Claude Layer 1 unavailable (${l1Errors.join(", ") || "upstream error"}). Fail-closed: please retry.`,
            code: "UPSTREAM_UNAVAILABLE",
          },
          { status: 503 }
        );
      }

      totalIn += decRes.inputTokens;
      totalOut += decRes.outputTokens;
      totalCost += computeAnthropicCost(decisionModelId, decRes.inputTokens, decRes.outputTokens);

      const l1RefundItems = sanitizeRefundItems(decRes.parsed.requestedRefundItems);
      const l1RefundSum = sumRefundItems(l1RefundItems);
      const l1Gate = SERVER_POLICY_DEFAULTS.layer1EscalationThreshold;
      const baseRouteTo: DecisionRouteTarget =
        body.routingStrategy === "frontier"
          ? "FRONTIER_LLM"
          : body.routingStrategy === "small"
          ? decRes.parsed.routeTo === "HUMAN_ESCALATE"
            ? "HUMAN_ESCALATE"
            : "FAST_SOLVER"
          : decRes.parsed.calibratedConfidence < l1Gate &&
            decRes.parsed.routeTo === "FAST_SOLVER"
          ? "FRONTIER_LLM"
          : decRes.parsed.routeTo;
      const routeTo: DecisionRouteTarget =
        baseRouteTo === "FAST_SOLVER" &&
        l1RefundSum !== null &&
        l1RefundSum > SERVER_POLICY_DEFAULTS.refundCapUsd &&
        body.routingStrategy === "routed"
          ? "FRONTIER_LLM"
          : baseRouteTo;

      const decisionTrace: DecisionModelTrace = {
        model: decisionModelId,
        intent: String(decRes.parsed.intent || baseResult.intent),
        complexity: decRes.parsed.complexity || "simple",
        calibratedConfidence: Math.max(
          0.1,
          Math.min(0.99, Number(decRes.parsed.calibratedConfidence) || 0.75)
        ),
        routeTo,
        latencyMs: decRes.latencyMs,
        outputTokens: decRes.outputTokens,
        requestedRefundItems: l1RefundItems,
        prompt: decisionPrompt,
      };

      // Layer 2 bypass for HUMAN_ESCALATE
      if (
        routeTo === "HUMAN_ESCALATE" ||
        baseResult.policyFlags.some((f) => f.startsWith("MANDATORY_REGULATED"))
      ) {
        return NextResponse.json(
          buildHumanEscalationResult({
            baseResult,
            provider: "claude",
            decisionModelId,
            decisionTrace,
            tStart,
            totalIn,
            totalOut,
            totalCost,
          })
        );
      }

      const solverCandidates = routeTo === "FRONTIER_LLM" ? sonnetCandidates : haikuCandidates;
      const primarySolverId = solverCandidates[0];
      const solverPrompt = buildSolverPrompt({
        channel: body.channel,
        routeTo,
        intent: decisionTrace.intent,
        complexity: decisionTrace.complexity,
        refundCapUsd: body.refundCapUsd,
        sanitizedText: baseResult.redaction.sanitizedText,
      });

      let solveRes: JsonCallSuccess<SolverPayload> | null = null;
      let usedSolverId = primarySolverId;
      const attemptedModels: string[] = [];
      const failureReasons: string[] = [];
      const skippedReasons: string[] = [];
      const tLayer2Start = Date.now();

      for (let i = 0; i < solverCandidates.length; i++) {
        const candidateId = solverCandidates[i];
        const isLast = i === solverCandidates.length - 1;
        if (!isLast) {
          const cooldownReason = getModelCooldown(candidateId);
          if (cooldownReason) {
            skippedReasons.push(`${cooldownReason} 5m cooldown`);
            continue;
          }
        }
        attemptedModels.push(candidateId);
        const hopTimeoutMs = routeTo === "FRONTIER_LLM" ? 7000 : 4500;
        const attempt = await callAnthropicJson<SolverPayload>(
          candidateId,
          solverPrompt,
          anthropicKey,
          1024,
          hopTimeoutMs
        );
        if (attempt.parsed) {
          solveRes = attempt;
          usedSolverId = candidateId;
          if (candidateId !== primarySolverId) {
            const reasonDetail = failureReasons[0] || skippedReasons[0] || "unavailable";
            baseResult.policyFlags.push(
              `MODEL_FAILOVER (${primarySolverId} ${reasonDetail} -> ${candidateId})`
            );
          }
          break;
        }
        markModelUnhealthy(candidateId, attempt.errorReason);
        failureReasons.push(attempt.errorReason);
      }

      const layer2LatencyMs = Date.now() - tLayer2Start;
      if (!solveRes) {
        return NextResponse.json(
          {
            error: `Live Claude Layer 2 unavailable (${failureReasons.join(", ") || "upstream error"}). Fail-closed: please retry.`,
            code: "UPSTREAM_UNAVAILABLE",
          },
          { status: 503 }
        );
      }

      totalIn += solveRes.inputTokens;
      totalOut += solveRes.outputTokens;
      totalCost += computeAnthropicCost(usedSolverId, solveRes.inputTokens, solveRes.outputTokens);

      const solverConfidence = Math.max(
        0.1,
        Math.min(
          0.99,
          Number(solveRes.parsed.confidence) || decisionTrace.calibratedConfidence
        )
      );
      const rawAction = (
        ["AUTO_RESOLVE", "CLARIFY", "HITL_APPROVAL", "ESCALATE"].includes(solveRes.parsed.action)
          ? solveRes.parsed.action
          : "CLARIFY"
      ) as TriageAction;
      const l2RefundItems = sanitizeRefundItems(solveRes.parsed.requestedRefundItems);
      const gate = applyPostLlmPolicyGate({
        intent: decisionTrace.intent,
        rawAction,
        solverConfidence,
        l1RefundItems,
        l2RefundItems,
        serverRefundCapUsd: SERVER_POLICY_DEFAULTS.refundCapUsd,
        serverAutoResolveThreshold: SERVER_POLICY_DEFAULTS.autoResolveThreshold,
      });
      const enforcedAction = gate.action;
      const mergedFlags = Array.from(
        new Set([
          ...baseResult.policyFlags.filter((f) => !f.startsWith("REFUND_ABOVE_CAP")),
          ...gate.policyFlags,
        ])
      );
      const liveToolCalls =
        enforcedAction === "ESCALATE"
          ? isPromptInjectionIntent(decisionTrace.intent)
            ? []
            : [createEscalationToolTrace(decisionTrace.intent)]
          : runMockMcpTools(
              decisionTrace.intent,
              gate.refundTotalUsd ?? undefined,
              SERVER_POLICY_DEFAULTS.refundCapUsd,
              false
            );

      const merged: TriageResult = {
        ...baseResult,
        provider: "claude",
        executionMode: routeTo === "FRONTIER_LLM" ? "live-dual-routed" : "live-claude",
        modelTier: routeTo === "FRONTIER_LLM" ? "claude-frontier" : "routed-small-only",
        modelUsed: `Tier 1 Router (${decisionModelId}) -> ${
          routeTo === "FRONTIER_LLM"
            ? `Tier 2 High-Reasoning (${usedSolverId})`
            : `Tier 1 Low-Reasoning (${usedSolverId})`
        }`,
        intent: decisionTrace.intent,
        action: enforcedAction,
        confidence: solverConfidence,
        extractedRefundTotalUsd: gate.refundTotalUsd,
        requestedRefundItems: gate.refundItems,
        policyFlags: mergedFlags,
        decisionTrace,
        layer2Trace: {
          status: "EXECUTED",
          tier:
            routeTo === "FRONTIER_LLM" ? "Tier 2 (High-Reasoning)" : "Tier 1 (Low-Reasoning)",
          primaryModel: primarySolverId,
          actualModel: usedSolverId,
          failoverTriggered: usedSolverId !== primarySolverId,
          attemptedModels,
          latencyMs: layer2LatencyMs,
          inputTokens: solveRes.inputTokens,
          outputTokens: solveRes.outputTokens,
          policyGateOutcome: gate.gateOutcome,
          prompt: solverPrompt,
        },
        toolCalls: liveToolCalls,
        reasoning: String(solveRes.parsed.reasoning || baseResult.reasoning),
        draftReply: String(solveRes.parsed.draftReply || baseResult.draftReply),
        latencyMs: Date.now() - tStart,
        tokenUsage: { input: totalIn, output: totalOut },
        costUsd: Number(totalCost.toFixed(5)),
        hitlStatus: enforcedAction === "HITL_APPROVAL" ? "PENDING" : undefined,
      };

      return NextResponse.json(merged);
    }

    // =========================================================================
    // LIVE GEMINI PATH: Tier 1 (Flash-Lite) -> Tier 2 (Flash / Failover)
    // =========================================================================
    const decisionModelId = "gemini-3.5-flash-lite";
    const decRes = await callGeminiJson<DecisionPayload>(
      decisionModelId,
      decisionPrompt,
      geminiKey!,
      384,
      undefined,
      2000
    );

    if (!decRes.parsed) {
      return NextResponse.json(
        {
          error: `Live Gemini Layer 1 unavailable (${decRes.errorReason}). Fail-closed: please retry.`,
          code: "UPSTREAM_UNAVAILABLE",
        },
        { status: 503 }
      );
    }

    totalIn += decRes.inputTokens;
    totalOut += decRes.outputTokens;
    totalCost += computeGeminiCost(decisionModelId, decRes.inputTokens, decRes.outputTokens);

    const l1RefundItems = sanitizeRefundItems(decRes.parsed.requestedRefundItems);
    const l1RefundSum = sumRefundItems(l1RefundItems);
    const l1Gate = SERVER_POLICY_DEFAULTS.layer1EscalationThreshold;
    const baseRouteTo: DecisionRouteTarget =
      body.routingStrategy === "frontier"
        ? "FRONTIER_LLM"
        : body.routingStrategy === "small"
        ? decRes.parsed.routeTo === "HUMAN_ESCALATE"
          ? "HUMAN_ESCALATE"
          : "FAST_SOLVER"
        : decRes.parsed.calibratedConfidence < l1Gate &&
          decRes.parsed.routeTo === "FAST_SOLVER"
        ? "FRONTIER_LLM"
        : decRes.parsed.routeTo;
    const routeTo: DecisionRouteTarget =
      baseRouteTo === "FAST_SOLVER" &&
      l1RefundSum !== null &&
      l1RefundSum > SERVER_POLICY_DEFAULTS.refundCapUsd &&
      body.routingStrategy === "routed"
        ? "FRONTIER_LLM"
        : baseRouteTo;

    const decisionTrace: DecisionModelTrace = {
      model: decisionModelId,
      intent: String(decRes.parsed.intent || baseResult.intent),
      complexity: decRes.parsed.complexity || "simple",
      calibratedConfidence: Math.max(
        0.1,
        Math.min(0.99, Number(decRes.parsed.calibratedConfidence) || 0.75)
      ),
      routeTo,
      latencyMs: decRes.latencyMs,
      outputTokens: decRes.outputTokens,
      requestedRefundItems: l1RefundItems,
      prompt: decisionPrompt,
    };

    // LAYER 2: Execution Tier based on Layer 1's Decision
    if (
      routeTo === "HUMAN_ESCALATE" ||
      baseResult.policyFlags.some((f) => f.startsWith("MANDATORY_REGULATED"))
    ) {
      return NextResponse.json(
        buildHumanEscalationResult({
          baseResult,
          provider: "gemini",
          decisionModelId,
          decisionTrace,
          tStart,
          totalIn,
          totalOut,
          totalCost,
        })
      );
    }

    const primarySolverId =
      routeTo === "FRONTIER_LLM" ? "gemini-flash-latest" : "gemini-3.5-flash-lite";
    const solverCandidates =
      routeTo === "FRONTIER_LLM"
        ? ["gemini-flash-latest", "gemini-3-flash-preview", "gemini-3.5-flash-lite"]
        : ["gemini-3.5-flash-lite", "gemini-flash-latest"];

    const solverPrompt = buildSolverPrompt({
      channel: body.channel,
      routeTo,
      intent: decisionTrace.intent,
      complexity: decisionTrace.complexity,
      refundCapUsd: body.refundCapUsd,
      sanitizedText: baseResult.redaction.sanitizedText,
    });

    let solveRes: JsonCallSuccess<SolverPayload> | null = null;
    let usedSolverId = primarySolverId;
    let usedThinkingBudget = 0;
    const attemptedModels: string[] = [];
    const failureReasons: string[] = [];
    const skippedReasons: string[] = [];
    const tLayer2Start = Date.now();

    const primaryHopTimeoutMs =
      body.channel === "voice_transcript" ? 850 : body.channel === "chat" ? 1000 : 2500;
    const secondaryHopTimeoutMs = body.channel === "email" ? 3000 : 1600;
    const finalHopTimeoutMs = body.channel === "email" ? 4000 : 2200;

    for (let i = 0; i < solverCandidates.length; i++) {
      const candidateId = solverCandidates[i];
      const isLastCandidate = i === solverCandidates.length - 1;

      if (!isLastCandidate) {
        const cooldownReason = getModelCooldown(candidateId);
        if (cooldownReason) {
          skippedReasons.push(`${cooldownReason} 5m cooldown`);
          continue;
        }
      }

      attemptedModels.push(candidateId);
      const thinkingBudget = 0;
      const hopTimeoutMs = isLastCandidate
        ? finalHopTimeoutMs
        : i === 0
        ? primaryHopTimeoutMs
        : secondaryHopTimeoutMs;
      let attempt = await callGeminiJson<SolverPayload>(
        candidateId,
        solverPrompt,
        geminiKey!,
        384,
        thinkingBudget,
        hopTimeoutMs
      );

      let finalBudget = thinkingBudget;
      if (
        !attempt.parsed &&
        isLastCandidate &&
        (attempt.errorReason.includes("JSON") || attempt.errorReason.includes("TRUNCATED"))
      ) {
        finalBudget = 256;
        attempt = await callGeminiJson<SolverPayload>(
          candidateId,
          solverPrompt,
          geminiKey!,
          1024,
          finalBudget,
          finalHopTimeoutMs
        );
      }

      if (attempt.parsed) {
        solveRes = attempt;
        usedSolverId = candidateId;
        usedThinkingBudget = finalBudget;
        if (candidateId !== primarySolverId) {
          const reasonDetail = failureReasons[0] || skippedReasons[0] || "unavailable";
          baseResult.policyFlags.push(
            `MODEL_FAILOVER (${primarySolverId} ${reasonDetail} -> ${candidateId})`
          );
        }
        break;
      } else {
        markModelUnhealthy(candidateId, attempt.errorReason);
        failureReasons.push(attempt.errorReason);
      }
    }
    const layer2LatencyMs = Date.now() - tLayer2Start;

    if (!solveRes) {
      return NextResponse.json(
        {
          error: `Live Gemini Layer 2 unavailable (${failureReasons.join(", ") || "upstream error"}). Fail-closed: please retry.`,
          code: "UPSTREAM_UNAVAILABLE",
        },
        { status: 503 }
      );
    }

    totalIn += solveRes.inputTokens;
    totalOut += solveRes.outputTokens;
    totalCost += computeGeminiCost(usedSolverId, solveRes.inputTokens, solveRes.outputTokens);

    const solverConfidence = Math.max(
      0.1,
      Math.min(0.99, Number(solveRes.parsed.confidence) || decisionTrace.calibratedConfidence)
    );
    const rawAction = (
      ["AUTO_RESOLVE", "CLARIFY", "HITL_APPROVAL", "ESCALATE"].includes(solveRes.parsed.action)
        ? solveRes.parsed.action
        : "CLARIFY"
    ) as TriageAction;
    const l2RefundItems = sanitizeRefundItems(solveRes.parsed.requestedRefundItems);
    const gate = applyPostLlmPolicyGate({
      intent: decisionTrace.intent,
      rawAction,
      solverConfidence,
      l1RefundItems,
      l2RefundItems,
      serverRefundCapUsd: SERVER_POLICY_DEFAULTS.refundCapUsd,
      serverAutoResolveThreshold: SERVER_POLICY_DEFAULTS.autoResolveThreshold,
    });
    const enforcedAction = gate.action;
    const mergedFlags = Array.from(
      new Set([
        ...baseResult.policyFlags.filter((f) => !f.startsWith("REFUND_ABOVE_CAP")),
        ...gate.policyFlags,
      ])
    );
    const liveToolCalls =
      enforcedAction === "ESCALATE"
        ? isPromptInjectionIntent(decisionTrace.intent)
          ? []
          : [createEscalationToolTrace(decisionTrace.intent)]
        : runMockMcpTools(
            decisionTrace.intent,
            gate.refundTotalUsd ?? undefined,
            SERVER_POLICY_DEFAULTS.refundCapUsd,
            false
          );

    const merged: TriageResult = {
      ...baseResult,
      provider: "gemini",
      executionMode: routeTo === "FRONTIER_LLM" ? "live-dual-routed" : "live-gemini",
      modelTier: routeTo === "FRONTIER_LLM" ? "routed-escalated-frontier" : "routed-small-only",
      modelUsed: `Tier 1 Router (${decisionModelId}) -> ${
        routeTo === "FRONTIER_LLM"
          ? `Tier 2 High-Reasoning (${usedSolverId})`
          : `Tier 1 Low-Reasoning (${usedSolverId})`
      }`,
      intent: decisionTrace.intent,
      action: enforcedAction,
      confidence: solverConfidence,
      extractedRefundTotalUsd: gate.refundTotalUsd,
      requestedRefundItems: gate.refundItems,
      policyFlags: mergedFlags,
      decisionTrace,
      layer2Trace: {
        status: "EXECUTED",
        tier:
          routeTo === "FRONTIER_LLM" ? "Tier 2 (High-Reasoning)" : "Tier 1 (Low-Reasoning)",
        primaryModel: primarySolverId,
        actualModel: usedSolverId,
        thinkingBudget: usedThinkingBudget,
        failoverTriggered: usedSolverId !== primarySolverId,
        attemptedModels,
        latencyMs: layer2LatencyMs,
        inputTokens: solveRes.inputTokens,
        outputTokens: solveRes.outputTokens,
        policyGateOutcome: gate.gateOutcome,
        prompt: solverPrompt,
      },
      toolCalls: liveToolCalls,
      reasoning: String(solveRes.parsed.reasoning || baseResult.reasoning),
      draftReply: String(solveRes.parsed.draftReply || baseResult.draftReply),
      latencyMs: Date.now() - tStart,
      tokenUsage: { input: totalIn, output: totalOut },
      costUsd: Number(totalCost.toFixed(5)),
      hitlStatus: enforcedAction === "HITL_APPROVAL" ? "PENDING" : undefined,
    };

    return NextResponse.json(merged);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Triage failed" },
      { status: 400 }
    );
  }
}
