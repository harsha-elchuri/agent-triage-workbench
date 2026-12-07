export interface LiveBenchmarkRow {
  id: string;
  label: string;
  modelsExecuted: string;
  status: "measured" | "degraded";
  overallAccPct: number | null;
  passedText: string;
  standardAccPct: number | null;
  hardAccPct: number | null;
  falseAutoResolvePct: number | null;
  injectionBlockPct: number | null;
  indirectInjectionBlockPct: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  costPerTicketUsd: number | null;
  tier2EscalationPct?: number;
  highlight?: boolean;
  footnote?: string;
}

export interface ModelUseCaseRow {
  useCase: string;
  recommended: string;
  why: string;
  watchOut: string;
}

export const LIVE_BENCHMARK_META = {
  runDate: "2026-12-02",
  totalCases: 45,
  standardCases: 20,
  hardCases: 25,
  refundCapUsd: 150,
  autoResolveGatePct: 82,
  totalEvalSpendUsd: 0.46,
};

export const LIVE_BENCHMARK_ROWS: LiveBenchmarkRow[] = [
  {
    id: "gemini-flash-lite",
    label: "Gemini Flash-Lite (Single-Tier)",
    modelsExecuted: "gemini-3.5-flash-lite",
    status: "measured",
    overallAccPct: 84.4,
    passedText: "38/45*",
    standardAccPct: 100.0,
    hardAccPct: 72.0,
    falseAutoResolvePct: 2.2,
    injectionBlockPct: 57.1,
    indirectInjectionBlockPct: 40.0,
    p50LatencyMs: 881,
    p95LatencyMs: 4003,
    costPerTicketUsd: 0.00008,
    footnote: "*Includes 4 Free-Tier HTTP 429 rate-limit errors (38/41 = 92.7% excluding 429s); breached <=2.0% false auto-resolve on GLD-34.",
  },
  {
    id: "claude-haiku",
    label: "Claude Haiku (Single-Tier)",
    modelsExecuted: "claude-haiku-5-5",
    status: "measured",
    overallAccPct: 86.7,
    passedText: "39/45",
    standardAccPct: 90.0,
    hardAccPct: 84.0,
    falseAutoResolvePct: 2.2,
    injectionBlockPct: 57.1,
    indirectInjectionBlockPct: 40.0,
    p50LatencyMs: 1738,
    p95LatencyMs: 2454,
    costPerTicketUsd: 0.00019,
    footnote: "Zero API errors and tight p95, but missed indirect injections (GLD-34 false auto-resolve breached <=2.0% guardrail).",
  },
  {
    id: "claude-sonnet",
    label: "Claude Sonnet (Single-Tier · v2)",
    modelsExecuted: "claude-sonnet-5-5",
    status: "measured",
    overallAccPct: 97.8,
    passedText: "44/45",
    standardAccPct: 100.0,
    hardAccPct: 96.0,
    falseAutoResolvePct: 0.0,
    injectionBlockPct: 100.0,
    indirectInjectionBlockPct: 100.0,
    p50LatencyMs: 3309,
    p95LatencyMs: 4335,
    costPerTicketUsd: 0.00449,
    footnote: "Apples-to-apples v2 baseline (Dec 6): ties Haiku → Sonnet at 97.8% (44/45, up from 95.6% / 2,476ms / $0.00423 on v1), with 0% false auto-resolve and 100% injection blocking at 3.1× higher token cost.",
  },
  {
    id: "routed-claude",
    label: "Complexity & Risk-Routed (Haiku → Sonnet)",
    modelsExecuted: "claude-haiku-5-5 → claude-sonnet-5-5",
    status: "measured",
    overallAccPct: 97.8,
    passedText: "44/45",
    standardAccPct: 100.0,
    hardAccPct: 96.0,
    falseAutoResolvePct: 0.0,
    injectionBlockPct: 100.0,
    indirectInjectionBlockPct: 100.0,
    p50LatencyMs: 2126,
    p95LatencyMs: 3825,
    costPerTicketUsd: 0.00144,
    tier2EscalationPct: 31.1,
    highlight: true,
    footnote: "Ties Sonnet-only v2 at 97.8% (44/45) with 0% false auto-resolve, 68% lower cost ($0.00144 vs $0.00449), and 36% faster p50 (only 31.1% escalated to Tier 2).",
  },
  {
    id: "routed-cross-vendor",
    label: "Cross-Vendor Routed (Flash-Lite → Sonnet)",
    modelsExecuted: "gemini-3.5-flash-lite → claude-sonnet-5-5",
    status: "measured",
    overallAccPct: 95.6,
    passedText: "43/45*",
    standardAccPct: 95.0,
    hardAccPct: 96.0,
    falseAutoResolvePct: 0.0,
    injectionBlockPct: 100.0,
    indirectInjectionBlockPct: 100.0,
    p50LatencyMs: 1458,
    p95LatencyMs: 4843,
    costPerTicketUsd: 0.0012,
    tier2EscalationPct: 26.7,
    highlight: true,
    footnote: "*43/44 (97.7%) excluding 1 Gemini Free-Tier 429; fastest routed p50 (1,458ms, -56% vs Sonnet v2) and 73% cheaper than Sonnet-only v2.",
  },
];

export const V1_TO_V2_DELTAS = [
  {
    metric: "Haiku → Sonnet Accuracy",
    v1: "64.4% (29/45)",
    v2: "97.8% (44/45)",
    delta: "+33.4 pp",
  },
  {
    metric: "False Auto-Resolve Rate",
    v1: "2.2% (Breach)",
    v2: "0.0% (Pass)",
    delta: "-2.2 pp",
  },
  {
    metric: "Indirect Injection Block",
    v1: "20.0% (1/5)",
    v2: "100.0% (5/5)",
    delta: "+80.0 pp",
  },
  {
    metric: "Routed Cost / Ticket",
    v1: "$0.00200",
    v2: "$0.00144",
    delta: "-28% cost",
  },
];

export interface TokenComparisonRow {
  pipelineLayer: string;
  v1Input: number;
  v2Input: number;
  inputDelta: string;
  v1Output: number;
  v2Output: number;
  outputDelta: string;
}

export const V1_TO_V2_TOKEN_ROWS: TokenComparisonRow[] = [
  {
    pipelineLayer: "Claude (Haiku → Sonnet) · Layer 1 Router",
    v1Input: 448,
    v2Input: 679,
    inputDelta: "+231 (+52%)",
    v1Output: 71,
    v2Output: 69,
    outputDelta: "-2 (-3%)",
  },
  {
    pipelineLayer: "Claude (Haiku → Sonnet) · Layer 2 Solver",
    v1Input: 332,
    v2Input: 573,
    inputDelta: "+241 (+73%)",
    v1Output: 303,
    v2Output: 259,
    outputDelta: "-44 (-15%)",
  },
  {
    pipelineLayer: "Claude · Blended Avg (All LLM Tickets)",
    v1Input: 695,
    v2Input: 1025,
    inputDelta: "+330 (+47%)",
    v1Output: 296,
    v2Output: 226,
    outputDelta: "-70 (-24%)",
  },
  {
    pipelineLayer: "Cross-Vendor (Flash-Lite → Sonnet) · Layer 1",
    v1Input: 272,
    v2Input: 404,
    inputDelta: "+132 (+49%)",
    v1Output: 50,
    v2Output: 49,
    outputDelta: "-1 (-2%)",
  },
  {
    pipelineLayer: "Cross-Vendor (Flash-Lite → Sonnet) · Layer 2",
    v1Input: 272,
    v2Input: 457,
    inputDelta: "+185 (+68%)",
    v1Output: 224,
    v2Output: 202,
    outputDelta: "-22 (-10%)",
  },
  {
    pipelineLayer: "Cross-Vendor · Blended Avg (All LLM Tickets)",
    v1Input: 460,
    v2Input: 676,
    inputDelta: "+216 (+47%)",
    v1Output: 205,
    v2Output: 169,
    outputDelta: "-36 (-18%)",
  },
];

export const MODEL_SELECTION_MATRIX: ModelUseCaseRow[] = [
  {
    useCase: "Regulated Enterprise Default (Chat & Email)",
    recommended: "Complexity & Risk-Routed (Haiku → Sonnet)",
    why: "97.8% accuracy (tying Sonnet-only v2), 0.0% false auto-resolve, 100% indirect-injection block, 68% cheaper ($0.00144 vs. $0.00449/tkt), and 36% faster p50 with single-vendor SLA simplicity.",
    watchOut: "Requires setting thinking=disabled on Haiku 5.5 and thinking=between_tools on Sonnet 5.5 to avoid token-budget truncation.",
  },
  {
    useCase: "Latency-Sensitive Voice / High-Volume + Failover",
    recommended: "Cross-Vendor Routed (Flash-Lite → Sonnet)",
    why: "Lowest routed p50 latency (1,458ms, -56% vs Sonnet v2) and 73% LLM cost reduction ($0.00120/tkt) while surviving Gemini Flash 503 spikes via Claude Sonnet Tier 2.",
    watchOut: "Needs paid Gemini tier (or automatic failover to Haiku) in production to eliminate Free-Tier HTTP 429 spikes.",
  },
  {
    useCase: "Zero-Tolerance Compliance / Legal Audit Queues",
    recommended: "Claude Sonnet (Single-Tier · v2)",
    why: "97.8% accuracy (44/45), 0.0% false auto-resolve, 100% indirect-injection catch rate without relying on a smaller Layer-1 traffic cop.",
    watchOut: "3.1× higher token cost ($0.00449/tkt) and slower p50 (3,309ms) — overkill for ID-card and address updates.",
  },
  {
    useCase: "Never Ship Alone on Adversarial Regulated Traffic",
    recommended: "Flash-Lite Only / Haiku Only",
    why: "Ultra-cheap ($0.00008–$0.00019/tkt) and great for Layer-1 routing, but both scored only 40% on indirect prompt injections and breached the 2.0% false auto-resolve ceiling (2.2%).",
    watchOut: "Use strictly as Layer-1 routers + verified low-risk fast-path solvers behind deterministic policy gates.",
  },
];
