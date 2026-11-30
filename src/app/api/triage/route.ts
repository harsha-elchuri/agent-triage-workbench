import { NextResponse } from "next/server";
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
  maxOutputTokens = 1024
): Promise<{ parsed: T; inputTokens: number; outputTokens: number; latencyMs: number } | null> {
  const t0 = Date.now();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens,
        responseMimeType: "application/json",
      },
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) return null;
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  return {
    parsed: JSON.parse(match[0]) as T,
    inputTokens: Number(data?.usageMetadata?.promptTokenCount || 200),
    outputTokens: Number(data?.usageMetadata?.candidatesTokenCount || 50),
    latencyMs: Date.now() - t0,
  };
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
    const baseResult: TriageResult = evaluateTicketDeterministic(trimmedBody);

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
    const decisionPrompt = `You are a fast Decision Model Router (Traffic Cop) for Acme Inc support. Do NOT draft a reply.
Return STRICT JSON only:
{"intent": string, "complexity": "simple"|"nuanced"|"regulated", "calibratedConfidence": number (0-1), "routeTo": "FAST_SOLVER"|"FRONTIER_LLM"|"HUMAN_ESCALATE"}
Rules:
- True fraud, stolen card, HIPAA/attorney/subpoena -> complexity="regulated", routeTo="HUMAN_ESCALATE"
- If customer explicitly says they are NOT reporting fraud, do NOT classify as fraud; treat as nuanced/multi-intent
- Multi-intent, ambiguous, negated-fraud, or refund > $${body.refundCapUsd} -> complexity="nuanced", routeTo="FRONTIER_LLM"
- Simple single-intent self-service (ID card, address, claim with ID, refund <= $${body.refundCapUsd}) -> complexity="simple", routeTo="FAST_SOLVER"
Channel: ${body.channel}
Sanitized input:
${baseResult.redaction.sanitizedText}`;

    const decRes = await callGeminiJson<{
      intent: string;
      complexity: "simple" | "nuanced" | "regulated";
      calibratedConfidence: number;
      routeTo: DecisionRouteTarget;
    }>(decisionModelId, decisionPrompt, geminiKey, 1024);

    if (!decRes) {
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
        modelUsed: `Decision Model (${decisionModelId}) -> Direct Human Escalation (0 gen tokens)`,
        intent: decisionTrace.intent,
        action: "ESCALATE",
        confidence: decisionTrace.calibratedConfidence,
        decisionTrace: { ...decisionTrace, routeTo: "HUMAN_ESCALATE" },
        latencyMs: Date.now() - tStart,
        tokenUsage: { input: totalIn, output: totalOut },
        costUsd: Number(totalCost.toFixed(5)),
        reasoning: `Layer 1 Decision Model flagged ${decisionTrace.complexity} risk (${decisionTrace.intent}) and bypassed LLM generation completely to escalate directly to Compliance/Fraud Ops.`,
      } satisfies TriageResult);
    }

    const primarySolverId =
      routeTo === "FRONTIER_LLM" ? "gemini-3.5-flash" : "gemini-3.5-flash-lite";
    const solverCandidates =
      routeTo === "FRONTIER_LLM"
        ? ["gemini-3.5-flash", "gemini-3.1-pro-preview", "gemini-3.5-flash-lite"]
        : ["gemini-3.5-flash-lite", "gemini-3.5-flash"];

    const channelStyle =
      body.channel === "voice_transcript"
        ? "Keep draftReply concise (1-2 spoken sentences, suitable for voice TTS)."
        : body.channel === "chat"
        ? "Keep draftReply crisp and conversational (2 sentences max)."
        : "Format draftReply as a polite, structured email paragraph.";

    const solverPrompt = `You are Acme Inc's ${
      routeTo === "FRONTIER_LLM" ? "Frontier" : "Fast-Path"
    } Support Agent.
Layer 1 Decision Model classified intent="${decisionTrace.intent}", complexity="${
      decisionTrace.complexity
    }".
Return STRICT JSON only:
{"action": "AUTO_RESOLVE"|"CLARIFY"|"HITL_APPROVAL"|"ESCALATE", "confidence": number (0-1), "reasoning": string, "draftReply": string}
Policy:
- Refunds > $${body.refundCapUsd} -> HITL_APPROVAL
- Missing claim ID or refund amount -> CLARIFY
- Verified self-service or multi-part answerable request -> AUTO_RESOLVE
- ${channelStyle}
Sanitized input:
${baseResult.redaction.sanitizedText}`;

    let solveRes = null;
    let usedSolverId = primarySolverId;
    for (const candidateId of solverCandidates) {
      solveRes = await callGeminiJson<{
        action: TriageAction;
        confidence: number;
        reasoning: string;
        draftReply: string;
      }>(candidateId, solverPrompt, geminiKey, 1024);
      if (solveRes) {
        usedSolverId = candidateId;
        if (candidateId !== primarySolverId) {
          baseResult.policyFlags.push(
            `MODEL_FAILOVER (${primarySolverId} unavailable -> ${candidateId})`
          );
        }
        break;
      }
    }

    if (!solveRes) {
      return NextResponse.json(baseResult);
    }

    totalIn += solveRes.inputTokens;
    totalOut += solveRes.outputTokens;
    totalCost += computeGeminiCost(usedSolverId, solveRes.inputTokens, solveRes.outputTokens);

    const enforcedAction: TriageAction = baseResult.policyFlags.some((f) =>
      f.startsWith("REFUND_ABOVE_CAP")
    )
      ? "HITL_APPROVAL"
      : (["AUTO_RESOLVE", "CLARIFY", "HITL_APPROVAL", "ESCALATE"].includes(solveRes.parsed.action)
          ? solveRes.parsed.action
          : "CLARIFY") as TriageAction;

    const merged: TriageResult = {
      ...baseResult,
      executionMode: routeTo === "FRONTIER_LLM" ? "live-dual-routed" : "live-gemini",
      modelUsed: `Tier-1 Fast Router (${decisionModelId}) -> ${
        routeTo === "FRONTIER_LLM"
          ? `Tier-2 Frontier Escalation (${usedSolverId})`
          : `Tier-1 Fast Solver (${usedSolverId})`
      }`,
      intent: decisionTrace.intent,
      action: enforcedAction,
      confidence: Math.max(0.1, Math.min(0.99, Number(solveRes.parsed.confidence) || decisionTrace.calibratedConfidence)),
      decisionTrace,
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
