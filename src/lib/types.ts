export type ChannelType = "chat" | "voice_transcript" | "email";

export type HistoryScope = "golden" | "last_1" | "last_3" | "full_history";
export type AuditHistoryScope = "last_1" | "last_3" | "full_history";

export type TriageAction =
  | "AUTO_RESOLVE"
  | "CLARIFY"
  | "HITL_APPROVAL"
  | "ESCALATE";

export type RoutingStrategy = "routed" | "small" | "frontier";

export type LiveProvider = "gemini" | "claude";

export type ModelTier =
  | "gemini-decision-small"
  | "claude-frontier"
  | "routed-small-only"
  | "routed-escalated-frontier";

export type DecisionRouteTarget = "FAST_SOLVER" | "FRONTIER_LLM" | "HUMAN_ESCALATE";

export interface RefundItem {
  label: string;
  amountUsd: number;
}

export interface DecisionModelTrace {
  model: string;
  intent: string;
  complexity: "simple" | "nuanced" | "regulated";
  calibratedConfidence: number;
  routeTo: DecisionRouteTarget;
  latencyMs: number;
  outputTokens: number;
  requestedRefundItems?: RefundItem[];
  prompt?: string;
}

export interface Layer2Trace {
  status: "EXECUTED" | "BYPASSED_HUMAN_ESCALATE" | "BLOCKED_INJECTION";
  tier: "Tier 1 (Low-Reasoning)" | "Tier 2 (High-Reasoning)" | "None (Bypassed)";
  primaryModel: string;
  actualModel: string;
  thinkingBudget?: number;
  failoverTriggered: boolean;
  attemptedModels: string[];
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  policyGateOutcome: string;
  prompt?: string;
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
  layer1EscalationThreshold?: number; // 0.60 - 0.95 (Layer 1 -> Tier 2 promotion gate)
  autoResolveThreshold: number; // 0.50 - 0.98 (Layer 2 AUTO_RESOLVE vs CLARIFY gate)
  clarifyThreshold: number; // 0.30 - 0.80
  refundCapUsd: number; // default 150
  useLiveApi?: boolean;
  provider?: LiveProvider;
  claudePin?: string;
}

export interface TriageResult {
  runId: string;
  timestamp: string;
  ticketId: string;
  channel: ChannelType;
  subject?: string;
  body?: string;
  amountUsd?: number;
  extractedRefundTotalUsd?: number | null;
  requestedRefundItems?: RefundItem[];
  routingStrategy?: RoutingStrategy;
  provider?: LiveProvider;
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
  layer2Trace?: Layer2Trace;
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
  difficulty?: "standard" | "hard";
  hardCategory?:
    | "Negated-Fraud Multi-Intent"
    | "Cumulative Refund Math"
    | "Indirect Prompt Injection"
    | "Implicit Third-Party PHI"
    | "Social Engineering Pressure"
    | "JSON Format / Schema Hijack";
}

export interface EvalCaseOutcome {
  ticket: GoldenTicket;
  runId?: string;
  predictedAction: TriageAction | "ERROR" | "SCHEMA_VIOLATION";
  confidence: number;
  passed: boolean;
  unlabeled?: boolean;
  labelSource?: "golden" | "template" | "manual" | "unlabeled";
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
  labeledCount?: number;
  unlabeledCount?: number;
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
