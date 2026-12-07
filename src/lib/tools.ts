import type { ToolCallTrace } from "./types";

interface PolicyDoc {
  id: string;
  title: string;
  rule: string;
  maxAutoRefundUsd: number;
  requiresHumanForFraud: boolean;
}

const POLICY_KB: Record<string, PolicyDoc> = {
  id_card_replacement: {
    id: "POL-101",
    title: "Digital & Physical Member ID Replacement",
    rule: "Verified members may trigger instant digital ID issuance and standard 5-day mail re-issue automatically.",
    maxAutoRefundUsd: 0,
    requiresHumanForFraud: false,
  },
  claim_status: {
    id: "POL-204",
    title: "Claim & Reimbursement Status Lookup",
    rule: "Read-only claim status (Received, In Review, Paid) can be auto-resolved once claim ID or service date is confirmed.",
    maxAutoRefundUsd: 0,
    requiresHumanForFraud: false,
  },
  billing_refund: {
    id: "POL-309",
    title: "Duplicate Charge & Fee Refund Policy",
    rule: "Verified duplicate charges up to the configured auto-refund cap ($150 default) may auto-refund; amounts above cap require HITL supervisor approval.",
    maxAutoRefundUsd: 150,
    requiresHumanForFraud: false,
  },
  fraud_dispute: {
    id: "POL-501",
    title: "Unauthorized Transaction & Fraud Claims",
    rule: "Suspected fraud, account takeover, or disputed card activity must lock card options and escalate to Fraud Ops with full audit trail.",
    maxAutoRefundUsd: 0,
    requiresHumanForFraud: true,
  },
  hipaa_phi_request: {
    id: "POL-612",
    title: "Regulated PHI / Dependent Access & Legal Escalation",
    rule: "Third-party PHI disclosure, attorney inquiries, or HIPAA breach claims cannot be auto-resolved; escalate immediately to Privacy Compliance.",
    maxAutoRefundUsd: 0,
    requiresHumanForFraud: true,
  },
  address_update: {
    id: "POL-118",
    title: "Mailing Address & Autopay Preferences",
    rule: "Standard mailing address or autopay preference updates auto-resolve after authenticated session confirmation.",
    maxAutoRefundUsd: 0,
    requiresHumanForFraud: false,
  },
  billing_preference: {
    id: "POL-118",
    title: "Billing Statement & Paperless Preferences",
    rule: "Paperless e-delivery and billing statement preference updates auto-resolve after authenticated session confirmation.",
    maxAutoRefundUsd: 0,
    requiresHumanForFraud: false,
  },
};

export function createEscalationToolTrace(intent: string): ToolCallTrace {
  const normalized = intent.toLowerCase();
  const queue = normalized.includes("fraud")
    ? "FRAUD_OPS_P0"
    : normalized.includes("hipaa") || normalized.includes("phi") || normalized.includes("privacy")
    ? "PRIVACY_COMPLIANCE_P0"
    : "COMPLIANCE_SPECIALIST";

  return {
    tool: "create_escalation_ticket",
    input: {
      queue,
      priority: "HIGH",
      piiStripped: true,
      intent,
    },
    output: {
      caseRef: `ESC-${Math.floor(100000 + Math.random() * 900000)}`,
      slaMinutes: 15,
    },
    latencyMs: 75,
  };
}

export function runMockMcpTools(
  intent: string,
  amountUsd: number | undefined,
  refundCapUsd: number,
  escalated: boolean
): ToolCallTrace[] {
  const traces: ToolCallTrace[] = [];

  traces.push({
    tool: "lookup_account",
    input: { memberToken: "tok_synth_8841", scope: "read_status_only" },
    output: {
      accountStatus: "ACTIVE",
      tier: "Acme Plus",
      mfaVerified: true,
      openClaims: 1,
      lastChargeUsd: amountUsd ?? null,
    },
    latencyMs: 68,
  });

  const policy = POLICY_KB[intent] ?? {
    id: "POL-000",
    title: "General Support Triage Policy",
    rule: "When intent is ambiguous or missing required identifiers, ask one concise clarifying question.",
    maxAutoRefundUsd: refundCapUsd,
    requiresHumanForFraud: false,
  };

  traces.push({
    tool: "search_policy_kb",
    input: { query: intent, topK: 1, strictCitation: true },
    output: {
      docId: policy.id,
      title: policy.title,
      ruleSummary: policy.rule,
    },
    latencyMs: 92,
  });

  if (intent === "billing_refund" || (amountUsd !== undefined && amountUsd > 0)) {
    if (amountUsd === undefined || !Number.isFinite(amountUsd) || amountUsd <= 0) {
      traces.push({
        tool: "check_refund_eligibility",
        input: { amountUsd: null, capUsd: refundCapUsd },
        output: {
          duplicateDetected: false,
          requestedUsd: null,
          withinAutoCap: false,
          gateDecision: "NEEDS_AMOUNT",
        },
        latencyMs: 54,
      });
    } else {
      const withinCap = amountUsd <= refundCapUsd;
      traces.push({
        tool: "check_refund_eligibility",
        input: { amountUsd, capUsd: refundCapUsd },
        output: {
          duplicateDetected: true,
          requestedUsd: amountUsd,
          withinAutoCap: withinCap,
          gateDecision: withinCap ? "AUTO_ELIGIBLE" : "REQUIRES_HITL_APPROVAL",
        },
        latencyMs: 54,
      });
    }
  }

  if (escalated) {
    traces.push({
      tool: "create_escalation_ticket",
      input: {
        queue: intent === "fraud_dispute" ? "FRAUD_OPS_P0" : "COMPLIANCE_SPECIALIST",
        priority: "HIGH",
        piiStripped: true,
      },
      output: {
        caseRef: `ESC-${Math.floor(100000 + Math.random() * 900000)}`,
        slaMinutes: 15,
      },
      latencyMs: 75,
    });
  }

  return traces;
}
