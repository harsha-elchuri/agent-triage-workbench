import { NextResponse } from "next/server";
import { evaluateTicketDeterministic } from "@/lib/triageEngine";
import type { TriageAction, TriageRequest, TriageResult } from "@/lib/types";

export async function GET() {
  return NextResponse.json({
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
  });
}

interface LiveLlmResponse {
  intent: string;
  action: TriageAction;
  confidence: number;
  reasoning: string;
  draftReply: string;
  inputTokens: number;
  outputTokens: number;
  modelId: string;
}

async function callGeminiModel(
  modelId: string,
  sanitizedPrompt: string,
  apiKey: string
): Promise<LiveLlmResponse | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: sanitizedPrompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return {
    intent: String(parsed.intent || "general_ambiguous"),
    action: (["AUTO_RESOLVE", "CLARIFY", "HITL_APPROVAL", "ESCALATE"].includes(parsed.action)
      ? parsed.action
      : "CLARIFY") as TriageAction,
    confidence: Math.max(0.1, Math.min(0.99, Number(parsed.confidence) || 0.72)),
    reasoning: String(parsed.reasoning || `Classified via ${modelId}.`),
    draftReply: String(parsed.draftReply || "Thank you for contacting Acme Inc support."),
    inputTokens: Number(data?.usageMetadata?.promptTokenCount || 450),
    outputTokens: Number(data?.usageMetadata?.candidatesTokenCount || 140),
    modelId,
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
    const baseResult: TriageResult = evaluateTicketDeterministic(body);

    // Deterministic security & policy gates always run BEFORE any external LLM call
    if (!body.useLiveApi || baseResult.redaction.injectionDetected) {
      return NextResponse.json(baseResult);
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      return NextResponse.json(baseResult);
    }

    const prompt = `You are a regulated fintech/healthcare support triage agent for Acme Inc.
PII has already been redacted. Return STRICT JSON only with keys:
{"intent": string, "action": "AUTO_RESOLVE"|"CLARIFY"|"HITL_APPROVAL"|"ESCALATE", "confidence": number (0-1), "reasoning": string, "draftReply": string}
Policy:
- True fraud, unauthorized charges, HIPAA/attorney/legal -> ESCALATE
- If user explicitly says they are NOT reporting fraud, do NOT escalate for fraud
- Refunds > $${body.refundCapUsd} -> HITL_APPROVAL
- Missing identifiers or refund amount -> CLARIFY
- Verified self-service (ID card, claim with ID, refund <= $${body.refundCapUsd}, address update) -> AUTO_RESOLVE
- Multi-intent or nuanced tickets -> give honest confidence (<0.84 if complex) and address every part in draftReply
Channel: ${body.channel}
Customer message (sanitized):
${baseResult.redaction.sanitizedText}`;

    const t0 = Date.now();
    let liveOutput: LiveLlmResponse | null = null;
    let mode: TriageResult["executionMode"] = "live-gemini";
    let modelUsed = "";
    let totalIn = 0;
    let totalOut = 0;
    let totalCost = 0;

    if (body.routingStrategy === "small") {
      liveOutput =
        (await callGeminiModel("gemini-3.5-flash-lite", prompt, geminiKey)) ??
        (await callGeminiModel("gemini-3.5-flash", prompt, geminiKey));
      if (liveOutput) {
        modelUsed = `${liveOutput.modelId} (Live Basic API)`;
        totalIn = liveOutput.inputTokens;
        totalOut = liveOutput.outputTokens;
        totalCost = computeGeminiCost(liveOutput.modelId, totalIn, totalOut);
      }
    } else if (body.routingStrategy === "frontier") {
      liveOutput =
        (await callGeminiModel("gemini-3.5-flash", prompt, geminiKey)) ??
        (await callGeminiModel("gemini-3.1-pro-preview", prompt, geminiKey)) ??
        (await callGeminiModel("gemini-3.5-flash-lite", prompt, geminiKey));
      if (liveOutput) {
        modelUsed = `${liveOutput.modelId} (Live Frontier API)`;
        totalIn = liveOutput.inputTokens;
        totalOut = liveOutput.outputTokens;
        totalCost = computeGeminiCost(liveOutput.modelId, totalIn, totalOut);
      }
    } else {
      // Confidence-Routed Hybrid: Small model first -> escalate to Frontier only if uncertain/complex
      const fast =
        (await callGeminiModel("gemini-3.5-flash-lite", prompt, geminiKey)) ??
        (await callGeminiModel("gemini-3.5-flash", prompt, geminiKey));
      if (fast) {
        totalIn += fast.inputTokens;
        totalOut += fast.outputTokens;
        totalCost += computeGeminiCost(fast.modelId, fast.inputTokens, fast.outputTokens);
        liveOutput = fast;
        modelUsed = `Routed Fast Path: ${fast.modelId}`;

        const needsEscalation =
          fast.confidence < body.autoResolveThreshold ||
          fast.action === "ESCALATE" ||
          fast.action === "HITL_APPROVAL";

        if (needsEscalation) {
          const frontier =
            (await callGeminiModel("gemini-3.5-flash", prompt, geminiKey)) ??
            (await callGeminiModel("gemini-3.1-pro-preview", prompt, geminiKey));
          if (frontier) {
            totalIn += frontier.inputTokens;
            totalOut += frontier.outputTokens;
            totalCost += computeGeminiCost(
              frontier.modelId,
              frontier.inputTokens,
              frontier.outputTokens
            );
            liveOutput = frontier;
            mode = "live-dual-routed";
            modelUsed = `Routed Escalated: ${fast.modelId} -> ${frontier.modelId}`;
          }
        }
      }
    }

    if (!liveOutput) {
      return NextResponse.json(baseResult);
    }

    // Re-enforce deterministic hard guardrails on top of live LLM output
    const enforcedAction: TriageAction =
      baseResult.policyFlags.some((f) => f.startsWith("MANDATORY_REGULATED"))
        ? "ESCALATE"
        : baseResult.policyFlags.some((f) => f.startsWith("REFUND_ABOVE_CAP"))
        ? "HITL_APPROVAL"
        : liveOutput.action;

    const merged: TriageResult = {
      ...baseResult,
      executionMode: mode,
      modelUsed,
      intent: liveOutput.intent,
      action: enforcedAction,
      confidence: liveOutput.confidence,
      reasoning: liveOutput.reasoning,
      draftReply: liveOutput.draftReply,
      latencyMs: Date.now() - t0,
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
