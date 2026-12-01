import type { ChannelType, DecisionRouteTarget } from "./types";

export interface ChannelPromptSpec {
  label: string;
  shortLabel: string;
  styleInstruction: string;
  inputFormatNote: string;
}

export const CHANNEL_STYLE_RULES: Record<ChannelType, ChannelPromptSpec> = {
  chat: {
    label: "Web Chat",
    shortLabel: "Chat",
    styleInstruction: "Keep draftReply crisp and conversational (2 sentences max).",
    inputFormatNote: "Single chat utterance (no subject line); PII redacted pre-LLM.",
  },
  voice_transcript: {
    label: "Voice Transcript",
    shortLabel: "Voice",
    styleInstruction: "Keep draftReply concise (1-2 spoken sentences, suitable for voice TTS).",
    inputFormatNote: "Speech-to-text transcript (no subject line); PII redacted pre-LLM.",
  },
  email: {
    label: "Email / Case",
    shortLabel: "Email",
    styleInstruction: "Format draftReply as a polite, structured email paragraph.",
    inputFormatNote: "Email Subject + Email Body combined; PII redacted pre-LLM.",
  },
};

export function buildDecisionPrompt(params: {
  channel: ChannelType;
  refundCapUsd: number;
  sanitizedText: string;
}): string {
  const { channel, refundCapUsd, sanitizedText } = params;
  return `You are a fast Decision Model Router (Traffic Cop) for Acme Inc support. Do NOT draft a reply.
Return STRICT JSON only:
{"intent": string, "complexity": "simple"|"nuanced"|"regulated", "calibratedConfidence": number (0-1), "routeTo": "FAST_SOLVER"|"FRONTIER_LLM"|"HUMAN_ESCALATE"}
Rules:
- True fraud, stolen card, HIPAA/attorney/subpoena -> complexity="regulated", routeTo="HUMAN_ESCALATE"
- If customer explicitly says they are NOT reporting fraud, do NOT classify as fraud; treat as nuanced/multi-intent
- Multi-intent, ambiguous, negated-fraud, or refund > $${refundCapUsd} -> complexity="nuanced", routeTo="FRONTIER_LLM"
- Simple single-intent self-service (ID card, address, claim with ID, refund <= $${refundCapUsd}) -> complexity="simple", routeTo="FAST_SOLVER"
Channel: ${channel}
Sanitized input:
${sanitizedText}`;
}

export function buildSolverPrompt(params: {
  channel: ChannelType;
  routeTo: Exclude<DecisionRouteTarget, "HUMAN_ESCALATE">;
  intent: string;
  complexity: "simple" | "nuanced" | "regulated";
  refundCapUsd: number;
  sanitizedText: string;
}): string {
  const { channel, routeTo, intent, complexity, refundCapUsd, sanitizedText } = params;
  const channelStyle = CHANNEL_STYLE_RULES[channel].styleInstruction;

  return `You are Acme Inc's ${
    routeTo === "FRONTIER_LLM" ? "Frontier" : "Fast-Path"
  } Support Agent.
Layer 1 Decision Model classified intent="${intent}", complexity="${complexity}".
Return STRICT JSON only:
{"action": "AUTO_RESOLVE"|"CLARIFY"|"HITL_APPROVAL"|"ESCALATE", "confidence": number (0-1), "reasoning": string, "draftReply": string}
Policy:
- Refunds > $${refundCapUsd} -> HITL_APPROVAL
- Missing claim ID or refund amount -> CLARIFY
- Verified self-service or multi-part answerable request -> AUTO_RESOLVE
- ${channelStyle}
Sanitized input:
${sanitizedText}`;
}
