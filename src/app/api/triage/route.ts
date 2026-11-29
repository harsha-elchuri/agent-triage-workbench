import { NextResponse } from "next/server";
import { evaluateTicketDeterministic } from "@/lib/triageEngine";
import type { TriageAction, TriageRequest, TriageResult } from "@/lib/types";

export async function GET() {
  return NextResponse.json({
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
  });
}

async function callGeminiLive(
  sanitizedPrompt: string,
  apiKey: string
): Promise<{
  intent: string;
  action: TriageAction;
  confidence: number;
  reasoning: string;
  draftReply: string;
  inputTokens: number;
  outputTokens: number;
} | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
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
    confidence: Math.max(0.1, Math.min(0.99, Number(parsed.confidence) || 0.7)),
    reasoning: String(parsed.reasoning || "Classified via Gemini live API."),
    draftReply: String(parsed.draftReply || "Thank you for contacting support."),
    inputTokens: Number(data?.usageMetadata?.promptTokenCount || 450),
    outputTokens: Number(data?.usageMetadata?.candidatesTokenCount || 140),
  };
}

async function callClaudeLive(
  sanitizedPrompt: string,
  apiKey: string
): Promise<{
  intent: string;
  action: TriageAction;
  confidence: number;
  reasoning: string;
  draftReply: string;
  inputTokens: number;
  outputTokens: number;
} | null> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 450,
      temperature: 0.1,
      messages: [{ role: "user", content: sanitizedPrompt }],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const raw = data?.content?.[0]?.text;
  if (!raw) return null;
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  const parsed = JSON.parse(jsonMatch[0]);
  return {
    intent: String(parsed.intent || "general_ambiguous"),
    action: (["AUTO_RESOLVE", "CLARIFY", "HITL_APPROVAL", "ESCALATE"].includes(parsed.action)
      ? parsed.action
      : "CLARIFY") as TriageAction,
    confidence: Math.max(0.1, Math.min(0.99, Number(parsed.confidence) || 0.75)),
    reasoning: String(parsed.reasoning || "Classified via Claude live API."),
    draftReply: String(parsed.draftReply || "Thank you for contacting support."),
    inputTokens: Number(data?.usage?.input_tokens || 520),
    outputTokens: Number(data?.usage?.output_tokens || 180),
  };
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
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (!geminiKey && !anthropicKey) {
      return NextResponse.json(baseResult);
    }

    const prompt = `You are a regulated fintech/healthcare support triage agent for AegisCare Financial.
PII has already been redacted. Return STRICT JSON only with keys:
{"intent": string, "action": "AUTO_RESOLVE"|"CLARIFY"|"HITL_APPROVAL"|"ESCALATE", "confidence": number (0-1), "reasoning": string, "draftReply": string}
Policy:
- Fraud, unauthorized charges, HIPAA/attorney/legal -> ESCALATE
- Refunds > $${body.refundCapUsd} -> HITL_APPROVAL
- Missing identifiers/amount -> CLARIFY
- Verified self-service (ID card, claim with ID, refund <= $${body.refundCapUsd}, address update) -> AUTO_RESOLVE
Ticket (sanitized):
${baseResult.redaction.sanitizedText}`;

    const t0 = Date.now();
    let liveOutput = null;
    let mode: TriageResult["executionMode"] = "deterministic-demo";
    let modelUsed = baseResult.modelUsed;

    if (body.routingStrategy === "frontier" && anthropicKey) {
      liveOutput = await callClaudeLive(prompt, anthropicKey);
      mode = "live-claude";
      modelUsed = "Claude Sonnet (Live API)";
    } else if (geminiKey) {
      liveOutput = await callGeminiLive(prompt, geminiKey);
      mode = "live-gemini";
      modelUsed = "Gemini 2.5 Flash (Live API)";
      if (
        body.routingStrategy === "routed" &&
        anthropicKey &&
        liveOutput &&
        liveOutput.confidence < body.autoResolveThreshold
      ) {
        const frontier = await callClaudeLive(prompt, anthropicKey);
        if (frontier) {
          liveOutput = frontier;
          mode = "live-dual-routed";
          modelUsed = "Routed: Gemini Flash -> Claude Sonnet (Live API)";
        }
      }
    } else if (anthropicKey) {
      liveOutput = await callClaudeLive(prompt, anthropicKey);
      mode = "live-claude";
      modelUsed = "Claude Sonnet (Live API)";
    }

    if (!liveOutput) {
      return NextResponse.json(baseResult);
    }

    // Re-enforce deterministic hard guardrails on top of live model output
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
      tokenUsage: {
        input: liveOutput.inputTokens,
        output: liveOutput.outputTokens,
      },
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
