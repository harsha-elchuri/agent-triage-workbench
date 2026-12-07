import type { RefundItem, TriageAction } from "./types";

export const SERVER_POLICY_DEFAULTS = {
  refundCapUsd: 150,
  autoResolveThreshold: 0.82,
  clarifyThreshold: 0.55,
  layer1EscalationThreshold: 0.85,
} as const;

export function sanitizeRefundItems(raw: unknown): RefundItem[] {
  if (!Array.isArray(raw)) return [];
  const items: RefundItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const amount = Number(obj.amountUsd);
    if (!Number.isFinite(amount) || amount <= 0 || amount >= 1_000_000) continue;
    const label =
      typeof obj.label === "string" && obj.label.trim().length > 0
        ? obj.label.trim().slice(0, 80)
        : "refund_item";
    items.push({
      label,
      amountUsd: Number(amount.toFixed(2)),
    });
  }
  return items;
}

export function sumRefundItems(items: RefundItem[]): number | null {
  if (items.length === 0) return null;
  const total = items.reduce((acc, item) => acc + item.amountUsd, 0);
  return Number(total.toFixed(2));
}

const NON_REFUND_CONTEXT_RE =
  /\b(deductible|out-of-pocket|annual\s+limit|policy\s+limit|coverage\s+limit|max\s+benefit)\b/i;

/**
 * Deterministic dollar extractor for offline simulator / fallback use ONLY.
 * Finds all $-amounts, ignores amounts immediately adjacent to non-refund context
 * (e.g. deductibles, policy limits), and sums the remaining refund-context amounts.
 */
export function extractRefundAmountsDeterministic(text: string): number | undefined {
  const regex = /\$\s?(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)/g;
  let total = 0;
  let found = false;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const start = Math.max(0, match.index - 30);
    const end = Math.min(text.length, match.index + match[0].length + 30);
    const windowText = text.slice(start, end);
    if (NON_REFUND_CONTEXT_RE.test(windowText)) {
      continue;
    }
    const val = parseFloat(match[1].replace(/,/g, ""));
    if (Number.isFinite(val) && val > 0) {
      total += val;
      found = true;
    }
  }
  return found ? Number(total.toFixed(2)) : undefined;
}

export interface PostLlmPolicyGateInput {
  intent: string;
  rawAction: TriageAction;
  solverConfidence: number;
  l1RefundItems: RefundItem[];
  l2RefundItems: RefundItem[];
  explicitAmountUsd?: number;
  serverRefundCapUsd?: number;
  serverAutoResolveThreshold?: number;
}

export interface PostLlmPolicyGateOutput {
  action: TriageAction;
  refundTotalUsd: number | null;
  refundItems: RefundItem[];
  policyFlags: string[];
  gateOutcome: string;
}

export function applyPostLlmPolicyGate(
  params: PostLlmPolicyGateInput
): PostLlmPolicyGateOutput {
  const serverRefundCapUsd =
    params.serverRefundCapUsd ?? SERVER_POLICY_DEFAULTS.refundCapUsd;
  const serverAutoResolveThreshold =
    params.serverAutoResolveThreshold ?? SERVER_POLICY_DEFAULTS.autoResolveThreshold;

  const refundItems =
    params.l2RefundItems.length > 0 ? params.l2RefundItems : params.l1RefundItems;

  const l1Sum = sumRefundItems(params.l1RefundItems);
  const l2Sum = sumRefundItems(params.l2RefundItems);
  const candidates = [l1Sum, l2Sum, params.explicitAmountUsd].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0
  );
  const refundTotalUsd =
    candidates.length > 0 ? Number(Math.max(...candidates).toFixed(2)) : null;

  const isRefundIntent =
    /refund|duplicate.*charge|double.*charge|overcharg|billing_refund|credit_back/i.test(
      params.intent
    );

  const policyFlags: string[] = [];

  // Rule 1: Over-cap refund -> deterministic HITL_APPROVAL override (never downgrade higher-severity security ESCALATE)
  if (
    params.rawAction !== "ESCALATE" &&
    refundTotalUsd !== null &&
    refundTotalUsd > serverRefundCapUsd
  ) {
    policyFlags.push(
      `REFUND_ABOVE_CAP ($${refundTotalUsd.toFixed(2)} > $${serverRefundCapUsd} server cap)`
    );
    return {
      action: "HITL_APPROVAL",
      refundTotalUsd,
      refundItems,
      policyFlags,
      gateOutcome: `Overrode -> HITL_APPROVAL (Structured refund total $${refundTotalUsd.toFixed(2)} > $${serverRefundCapUsd} server cap)`,
    };
  }

  // Rule 2: Refund intent with missing/unknown amount -> fail-closed CLARIFY (never AUTO_RESOLVE)
  if (isRefundIntent && refundTotalUsd === null && params.rawAction === "AUTO_RESOLVE") {
    policyFlags.push("REFUND_AMOUNT_UNKNOWN_BLOCKED");
    return {
      action: "CLARIFY",
      refundTotalUsd: null,
      refundItems,
      policyFlags,
      gateOutcome: "Blocked AUTO_RESOLVE -> CLARIFY (Refund amount missing; fail-closed)",
    };
  }

  // Rule 3: L2 confidence floor gate
  if (
    params.rawAction === "AUTO_RESOLVE" &&
    params.solverConfidence < serverAutoResolveThreshold
  ) {
    return {
      action: "CLARIFY",
      refundTotalUsd,
      refundItems,
      policyFlags,
      gateOutcome: `Downgraded -> CLARIFY (L2 conf ${Math.round(params.solverConfidence * 100)}% < ${Math.round(serverAutoResolveThreshold * 100)}% server gate)`,
    };
  }

  return {
    action: params.rawAction,
    refundTotalUsd,
    refundItems,
    policyFlags,
    gateOutcome: `Passed post-LLM policy gate -> ${params.rawAction}`,
  };
}
