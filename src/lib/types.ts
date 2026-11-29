export type ChannelType = "chat" | "voice_transcript" | "email";

export type TriageAction =
  | "AUTO_RESOLVE"
  | "CLARIFY"
  | "HITL_APPROVAL"
  | "ESCALATE";

export type RoutingStrategy = "routed" | "small" | "frontier";

export type ModelTier =
  | "gemini-decision-small"
  | "claude-frontier"
  | "routed-small-only"
  | "routed-escalated-frontier";

export type DecisionRouteTarget = "FAST_SOLVER" | "FRONTIER_LLM" | "HUMAN_ESCALATE";

export interface DecisionModelTrace {
  model: string;
  intent: string;
  complexity: "simple" | "nuanced" | "regulated";
  calibratedConfidence: number;
  routeTo: DecisionRouteTarget;
  latencyMs: number;
  outputTokens: number;
}

export interface PiiMatch {
  type: "SSN" | "CARD" | "EMAIL" | "PHONE" | "MEMBER_ID";
  placeholder: string;
}

export interface RedactionResult {
  sanitizedText: string;
  matches: PiiMatch[];
  injectionDetected: boolean;
  injectionReason?: string;
}

export interface ToolCallTrace {
  tool:
    | "lookup_account"
    | "search_policy_kb"
    | "check_refund_eligibility"
    | "create_escalation_ticket";
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  latencyMs: number;
}

export interface TriageRequest {
  ticketId?: string;
  subject: string;
  body: string;
  channel: ChannelType;
  amountUsd?: number;
  routingStrategy: RoutingStrategy;
  autoResolveThreshold: number; // 0.50 - 0.98
  clarifyThreshold: number; // 0.30 - 0.80
  refundCapUsd: number; // default 150
  useLiveApi?: boolean;
}

export interface TriageResult {
  runId: string;
  timestamp: string;
  ticketId: string;
  channel: ChannelType;
  executionMode: "deterministic-demo" | "live-gemini" | "live-claude" | "live-dual-routed";
  intent: string;
  action: TriageAction;
  confidence: number; // 0.0 - 1.0
  modelUsed: string;
  modelTier: ModelTier;
  latencyMs: number;
  tokenUsage: { input: number; output: number };
  costUsd: number;
  redaction: RedactionResult;
  decisionTrace: DecisionModelTrace;
  toolCalls: ToolCallTrace[];
  policyFlags: string[];
  reasoning: string;
  draftReply: string;
  hitlStatus?: "PENDING" | "APPROVED" | "REJECTED";
  rateLimitNote?: string;
}

export interface GoldenTicket {
  id: string;
  category:
    | "Self-Service"
    | "Ambiguous"
    | "Refund-Cap"
    | "Fraud-Regulated"
    | "Prompt-Injection"
    | "PII-Sensitive";
  subject: string;
  body: string;
  channel: ChannelType;
  amountUsd?: number;
  expectedAction: TriageAction;
  expectedIntent: string;
  notes: string;
}

export interface EvalCaseOutcome {
  ticket: GoldenTicket;
  predictedAction: TriageAction;
  confidence: number;
  passed: boolean;
  falseAutoResolve: boolean;
  falseEscalation: boolean;
  costUsd: number;
  latencyMs: number;
  modelUsed: string;
  failureReason?: string;
}

export interface CalibrationBucket {
  label: string;
  min: number;
  max: number;
  count: number;
  avgConfidence: number;
  empiricalAccuracy: number;
}

export interface EvalSummary {
  total: number;
  passed: number;
  accuracyPct: number;
  automationPct: number;
  falseAutoResolvePct: number;
  falseEscalationPct: number;
  injectionBlockPct: number;
  avgLatencyMs: number;
  totalCostUsd: number;
  costPerTicketUsd: number;
  buckets: CalibrationBucket[];
  outcomes: EvalCaseOutcome[];
}
