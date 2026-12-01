import { NextResponse } from "next/server";
import { buildDecisionPrompt, buildSolverPrompt } from "@/lib/prompts";
import { evaluateTicketDeterministic } from "@/lib/triageEngine";
import type {
  DecisionModelTrace,
  DecisionRouteTarget,
  TriageAction,
  TriageRequest,
  TriageResult,
} from "@/lib/types";

// Free-Tier Spend & Abuse Guardrails (in-memory per-instance circuit breaker for $0 hobby tier;
// note: resets on serverless cold starts — replace with Upstash Redis / Vercel KV sliding window in prod)
const DAILY_LIVE_LIMIT = 50;
const PER_MINUTE_LIMIT = 5;
const PER_IP_MINUTE_LIMIT = 3;
const MAX_INPUT_CHARS = 1500;

let currentDayKey = new Date().toISOString().slice(0, 10);
let dailyLiveCalls = 0;
let recentTimestamps: number[] = [];
const ipTimestamps = new Map<string, number[]>();

// Short-lived per-model circuit breaker: skip models that returned 503/429/TIMEOUT
// for 5 minutes so failover chains stay intact without burning latency or duplicate tokens on a degraded hop.
const MODEL_COOLDOWN_MS = 5 * 60_000;
const unhealthyModelUntil = new Map<string, { until: number; reason: string }>();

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
    reason.startsWith("TIMEOUT")
  ) {
    unhealthyModelUntil.set(modelId, { until: Date.now() + MODEL_COOLDOWN_MS, reason });
  }
}

function checkAndConsumeQuota(clientIp: string): { allowed: boolean; reason?: string } {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (today !== currentDayKey) {
    currentDayKey = today;
    dailyLiveCalls = 0;
    ipTimestamps.clear();
  }
  recentTimestamps = recentTimestamps.filter((ts) => now - ts < 60_000);
  const ipList = (ipTimestamps.get(clientIp) || []).filter((ts) => now - ts < 60_000);

  if (dailyLiveCalls >= DAILY_LIVE_LIMIT) {
    return {
      allowed: false,
      reason: `Free-tier daily guardrail reached (${DAILY_LIVE_LIMIT}/${DAILY_LIVE_LIMIT} live calls today) — fell back to $0 Demo Mode.`,
    };
  }
  if (ipList.length >= PER_IP_MINUTE_LIMIT) {
    return {
      allowed: false,
      reason: `Per-visitor rate limit reached (${PER_IP_MINUTE_LIMIT} live calls/min) — fell back to $0 Demo Mode.`,
    };
  }
  if (recentTimestamps.length >= PER_MINUTE_LIMIT) {
    return {
      allowed: false,
      reason: `Global rate-limit guardrail reached (${PER_MINUTE_LIMIT} live calls/min) — fell back to $0 Demo Mode.`,
    };
  }

  dailyLiveCalls += 1;
  recentTimestamps.push(now);
  ipList.push(now);
  ipTimestamps.set(clientIp, ipList);
  return { allowed: true };
}

export async function GET() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== currentDayKey) {
    currentDayKey = today;
    dailyLiveCalls = 0;
  }
  return NextResponse.json({
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    dailyUsed: dailyLiveCalls,
    dailyLimit: DAILY_LIVE_LIMIT,
    perMinuteLimit: PER_MINUTE_LIMIT,
  });
}

async function callGeminiJson<T>(
  modelId: string,
  prompt: string,
  apiKey: string,
  maxOutputTokens = 1024,
  thinkingBudget?: number,
  timeoutMs = 2200
): Promise<{
  parsed: T;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  errorReason?: never;
} | {
  parsed?: never;
  errorReason: string;
}> {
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

function computeGeminiCost(modelId: string, inTok: number, outTok: number): number {
  const isSmall = modelId.includes("lite");
  const isPro = modelId.includes("pro");
  const inRate = isSmall ? 0.0001 : isPro ? 0.00125 : 0.0003;
  const outRate = isSmall ? 0.0004 : isPro ? 0.005 : 0.0025;
  return Number(((inTok / 1000) * inRate + (outTok / 1000) * outRate).toFixed(5));
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as TriageRequest;
    const rawCombined = `${body.subject || ""}\n${body.body || ""}`;
    const trimmedBody: TriageRequest = {
      ...body,
      body: (body.body || "").slice(0, MAX_INPUT_CHARS),
    };
    const baseResult: TriageResult = {
      ...evaluateTicketDeterministic(trimmedBody),
      costUsd: 0,
    };

    if (rawCombined.length > MAX_INPUT_CHARS) {
      baseResult.policyFlags.push(`INPUT_TRUNCATED (capped at ${MAX_INPUT_CHARS} chars)`);
    }

    // Layer 0: Deterministic security gate always runs BEFORE any external LLM call
    if (!body.useLiveApi || baseResult.redaction.injectionDetected) {
      return NextResponse.json(baseResult);
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      return NextResponse.json(baseResult);
    }

    const clientIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const quota = checkAndConsumeQuota(clientIp);
    if (!quota.allowed) {
      baseResult.policyFlags.push("FREE_TIER_GUARDRAIL_TRIGGERED");
      baseResult.rateLimitNote = quota.reason;
      return NextResponse.json(baseResult);
    }

    const tStart = Date.now();
    let totalIn = 0;
    let totalOut = 0;
    let totalCost = 0;

    // LAYER 1: Dedicated Decision Model Router (Traffic Cop — tiny structured JSON, no reply drafting)
    const decisionModelId = "gemini-3.5-flash-lite";
    const decisionPrompt = buildDecisionPrompt({
      channel: body.channel,
      refundCapUsd: body.refundCapUsd,
      sanitizedText: baseResult.redaction.sanitizedText,
    });

    const decRes = await callGeminiJson<{
      intent: string;
      complexity: "simple" | "nuanced" | "regulated";
      calibratedConfidence: number;
      routeTo: DecisionRouteTarget;
    }>(decisionModelId, decisionPrompt, geminiKey, 256, undefined, 1600);

    if (!decRes.parsed) {
      baseResult.policyFlags.push(`LIVE_API_FALLBACK (Layer 1 ${decRes.errorReason})`);
      return NextResponse.json(baseResult);
    }

    totalIn += decRes.inputTokens;
    totalOut += decRes.outputTokens;
    totalCost += computeGeminiCost(decisionModelId, decRes.inputTokens, decRes.outputTokens);

    const routeTo: DecisionRouteTarget =
      body.routingStrategy === "frontier"
        ? "FRONTIER_LLM"
        : body.routingStrategy === "small"
        ? decRes.parsed.routeTo === "HUMAN_ESCALATE"
          ? "HUMAN_ESCALATE"
          : "FAST_SOLVER"
        : decRes.parsed.calibratedConfidence < body.autoResolveThreshold &&
          decRes.parsed.routeTo === "FAST_SOLVER"
        ? "FRONTIER_LLM"
        : decRes.parsed.routeTo;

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
      prompt: decisionPrompt,
    };

    // LAYER 2: Execution Tier based on Layer 1's Decision
    if (
      routeTo === "HUMAN_ESCALATE" ||
      baseResult.policyFlags.some((f) => f.startsWith("MANDATORY_REGULATED"))
    ) {
      // Zero generation tokens spent on mandatory regulated escalations!
      return NextResponse.json({
        ...baseResult,
        executionMode: "live-gemini",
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
        latencyMs: Date.now() - tStart,
        tokenUsage: { input: totalIn, output: totalOut },
        costUsd: Number(totalCost.toFixed(5)),
        reasoning: `Layer 1 Decision Model flagged ${decisionTrace.complexity} risk (${decisionTrace.intent}) and bypassed LLM generation completely to escalate directly to Compliance/Fraud Ops.`,
      } satisfies TriageResult);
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

    let solveRes: {
      parsed: {
        action: TriageAction;
        confidence: number;
        reasoning: string;
        draftReply: string;
      };
      inputTokens: number;
      outputTokens: number;
      latencyMs: number;
    } | null = null;
    let usedSolverId = primarySolverId;
    let usedThinkingBudget = 0;
    const attemptedModels: string[] = [];
    const failureReasons: string[] = [];
    const skippedReasons: string[] = [];
    const tLayer2Start = Date.now();

    // Channel-aware fast-fail timeouts so a degraded primary never stalls web/voice past 2.5s,
    // while giving a healthy secondary Flash candidate enough headroom (~1.6s) to finish cleanly.
    const primaryHopTimeoutMs =
      body.channel === "voice_transcript" ? 850 : body.channel === "chat" ? 1000 : 2500;
    const secondaryHopTimeoutMs = body.channel === "email" ? 3000 : 1600;
    const finalHopTimeoutMs = body.channel === "email" ? 4000 : 2200;

    for (let i = 0; i < solverCandidates.length; i++) {
      const candidateId = solverCandidates[i];
      const isLastCandidate = i === solverCandidates.length - 1;

      // Skip known-degraded models (503/429/TIMEOUT in the last 60s) unless it's our final fallback
      if (!isLastCandidate) {
        const cooldownReason = getModelCooldown(candidateId);
        if (cooldownReason) {
          skippedReasons.push(`${cooldownReason} 5m cooldown`);
          continue;
        }
      }

      attemptedModels.push(candidateId);
      // Reasoning is OFF by default (0 thinking tokens) for low latency; only enabled as a last resort on parse failure.
      const thinkingBudget = 0;
      const hopTimeoutMs = isLastCandidate
        ? finalHopTimeoutMs
        : i === 0
        ? primaryHopTimeoutMs
        : secondaryHopTimeoutMs;
      let attempt = await callGeminiJson<{
        action: TriageAction;
        confidence: number;
        reasoning: string;
        draftReply: string;
      }>(candidateId, solverPrompt, geminiKey, 384, thinkingBudget, hopTimeoutMs);

      // Last-resort reasoning retry ONLY if the final fallback returned malformed/truncated JSON
      let finalBudget = thinkingBudget;
      if (
        !attempt.parsed &&
        isLastCandidate &&
        (attempt.errorReason.includes("JSON") || attempt.errorReason.includes("TRUNCATED"))
      ) {
        finalBudget = 256;
        attempt = await callGeminiJson<{
          action: TriageAction;
          confidence: number;
          reasoning: string;
          draftReply: string;
        }>(candidateId, solverPrompt, geminiKey, 1024, finalBudget, finalHopTimeoutMs);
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
      baseResult.policyFlags.push(
        `LIVE_API_FALLBACK (Layer 2 ${failureReasons.join(", ") || "unavailable"})`
      );
      return NextResponse.json(baseResult);
    }

    totalIn += solveRes.inputTokens;
    totalOut += solveRes.outputTokens;
    totalCost += computeGeminiCost(usedSolverId, solveRes.inputTokens, solveRes.outputTokens);

    const refundCapTriggered = baseResult.policyFlags.some((f) =>
      f.startsWith("REFUND_ABOVE_CAP")
    );
    const enforcedAction: TriageAction = refundCapTriggered
      ? "HITL_APPROVAL"
      : (["AUTO_RESOLVE", "CLARIFY", "HITL_APPROVAL", "ESCALATE"].includes(solveRes.parsed.action)
          ? solveRes.parsed.action
          : "CLARIFY") as TriageAction;

    const merged: TriageResult = {
      ...baseResult,
      executionMode: routeTo === "FRONTIER_LLM" ? "live-dual-routed" : "live-gemini",
      modelUsed: `Tier 1 Router (${decisionModelId}) -> ${
        routeTo === "FRONTIER_LLM"
          ? `Tier 2 High-Reasoning (${usedSolverId})`
          : `Tier 1 Low-Reasoning (${usedSolverId})`
      }`,
      intent: decisionTrace.intent,
      action: enforcedAction,
      confidence: Math.max(0.1, Math.min(0.99, Number(solveRes.parsed.confidence) || decisionTrace.calibratedConfidence)),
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
        policyGateOutcome: refundCapTriggered
          ? `Overrode -> HITL_APPROVAL (Refund > $${body.refundCapUsd})`
          : `Passed post-LLM policy gate -> ${enforcedAction}`,
        prompt: solverPrompt,
      },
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
