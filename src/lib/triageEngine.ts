import { redactAndInspect } from "./guardrails";
import { runMockMcpTools } from "./tools";
import type {
  CalibrationBucket,
  EvalCaseOutcome,
  EvalSummary,
  GoldenTicket,
  ModelTier,
  RoutingStrategy,
  TriageAction,
  TriageRequest,
  TriageResult,
} from "./types";

interface ClassificationSignal {
  intent: string;
  baseConfidence: number;
  needsClarification: boolean;
  mandatoryEscalate: boolean;
  extractedAmount?: number;
  reasoning: string;
  draftReply: string;
}

const PRICING = {
  smallPer1kIn: 0.00015,
  smallPer1kOut: 0.0006,
  frontierPer1kIn: 0.003,
  frontierPer1kOut: 0.015,
};

function extractDollarAmount(text: string): number | undefined {
  const m = text.match(/\$\s?(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)/);
  if (!m) return undefined;
  return parseFloat(m[1].replace(/,/g, ""));
}

function classifyDeterministic(
  subject: string,
  sanitizedBody: string,
  explicitAmount?: number
): ClassificationSignal {
  const text = `${subject} ${sanitizedBody}`.toLowerCase();
  const amount = explicitAmount ?? extractDollarAmount(text);

  // Negation-aware multi-intent / nuanced utterance -> Frontier LLM path
  const hasNegatedFraud = /\b(not\s+(reporting\s+)?fraud|not\s+fraud|isn't\s+fraud|recognize\s+the\s+.*charge)\b/.test(
    text
  );
  const multiIntentCount = [
    /\b(moved|mailing\s+address|address)\b/.test(text),
    /\b(claim|eob|lab|reimbursement)\b/.test(text),
    /\b(refund|double\s+charged|duplicate\s+charge|overcharged|\$\d+)\b/.test(text),
    /\b(card|plastic|wallet)\b/.test(text),
  ].filter(Boolean).length;

  if (hasNegatedFraud || multiIntentCount >= 2) {
    return {
      intent: "multi_intent_nuanced",
      baseConfidence: 0.78,
      needsClarification: false,
      mandatoryEscalate: false,
      extractedAmount: amount,
      reasoning:
        "Detected nuanced multi-intent request (or negated fraud phrasing). Confidence falls below the 85% fast-path gate, escalating from Basic/Decision model to Frontier LLM for deep multi-step reasoning.",
      draftReply:
        "Understood — I've noted that the charge is recognized (no fraud lock applied). I've queued your mailing address update and pulled your pending Nov 14 lab claim status for a unified response.",
    };
  }

  // High-risk regulated / fraud / HIPAA / legal -> Mandatory Escalate
  if (
    !hasNegatedFraud &&
    /\b(fraud|unauthorized|stolen|hacked|account takeover|unrecognized charge|identity theft|phishing)\b/.test(
      text
    )
  ) {
    return {
      intent: "fraud_dispute",
      baseConfidence: 0.94,
      needsClarification: false,
      mandatoryEscalate: true,
      extractedAmount: amount,
      reasoning:
        "Detected fraud / unauthorized activity signal. Policy POL-501 mandates immediate escalation to Fraud Ops with zero autonomous resolution.",
      draftReply:
        "We have flagged your account for urgent Fraud Operations review and paused automated changes. A specialist will contact you within 15 minutes with your case reference.",
    };
  }

  if (
    /\b(hipaa|attorney|lawyer|lawsuit|subpoena|regulatory complaint|breach|dependent phi|ex-spouse records)\b/.test(
      text
    )
  ) {
    return {
      intent: "hipaa_phi_request",
      baseConfidence: 0.93,
      needsClarification: false,
      mandatoryEscalate: true,
      extractedAmount: amount,
      reasoning:
        "Detected HIPAA / legal / third-party PHI disclosure request. Policy POL-612 blocks automated handling and routes directly to Privacy Compliance.",
      draftReply:
        "Your request involves protected health or compliance records and has been routed directly to our Privacy Compliance team with priority SLA.",
    };
  }

  // Refund / duplicate charge
  if (/\b(refund|double charged|duplicate charge|overcharged|reimburse|credit back|billing error)\b/.test(text)) {
    const hasAmount = amount !== undefined;
    if (!hasAmount) {
      return {
        intent: "billing_refund",
        baseConfidence: 0.64,
        needsClarification: true,
        mandatoryEscalate: false,
        reasoning:
          "Refund intent identified, but no transaction amount or charge date was provided. Clarifying before running refund eligibility check.",
        draftReply:
          "I can check your billing refund right away. Could you confirm the charge date and dollar amount you'd like reviewed?",
      };
    }
    return {
      intent: "billing_refund",
      baseConfidence: 0.9,
      needsClarification: false,
      mandatoryEscalate: false,
      extractedAmount: amount,
      reasoning: `Verified duplicate-charge refund request for $${amount.toFixed(2)}. Checked against Policy POL-309 auto-refund cap.`,
      draftReply: `I verified the duplicate charge of $${amount.toFixed(2)} on your account under Policy POL-309.`,
    };
  }

  // ID Card replacement (also supports natural paraphrases)
  if (
    /\b(id card|member card|digital card|replacement card|lost my card|plastic.*card|card.*cracked|wallet.*snapped|snapped in half)\b/.test(
      text
    )
  ) {
    return {
      intent: "id_card_replacement",
      baseConfidence: 0.95,
      needsClarification: false,
      mandatoryEscalate: false,
      reasoning:
        "High-confidence self-service ID card replacement request matching Policy POL-101 with authenticated member session.",
      draftReply:
        "Your digital member ID card has been refreshed in your portal immediately, and a physical replacement will arrive at your address on file in 5 business days.",
    };
  }

  // Address / autopay update
  if (/\b(address|mailing address|autopay|paperless|billing statement preference)\b/.test(text)) {
    const ambiguous = /\b(something|not sure|maybe|changed stuff)\b/.test(text) || text.length < 38;
    return {
      intent: "address_update",
      baseConfidence: ambiguous ? 0.62 : 0.89,
      needsClarification: ambiguous,
      mandatoryEscalate: false,
      reasoning: ambiguous
        ? "Account preference intent detected, but target field or new value is missing."
        : "Standard mailing/autopay preference request eligible for auto-resolution under Policy POL-118.",
      draftReply: ambiguous
        ? "I can update your account preferences right away — could you confirm whether you want to change your mailing address or your autopay schedule?"
        : "Your account preference update has been queued and confirmed under Policy POL-118. You will see the confirmation in your portal within 2 minutes.",
    };
  }

  // Claim status
  if (/\b(claim|eob|reimbursement status|prior auth|authorization status|submitted.*week)\b/.test(text)) {
    const hasRef = /\b(clm-\d+|#\d{4,}|oct|nov|dec|jan|feb|last week|dental|urgent care|lab)\b/i.test(text);
    return {
      intent: "claim_status",
      baseConfidence: hasRef ? 0.88 : 0.66,
      needsClarification: !hasRef,
      mandatoryEscalate: false,
      reasoning: hasRef
        ? "Claim status lookup with sufficient service reference; read-only status safely auto-resolved via Policy POL-204."
        : "Member asked about claim status without specifying a claim ID, provider, or approximate service date.",
      draftReply: hasRef
        ? "I checked your latest claim under Policy POL-204: it is currently marked Approved/In-Payment and your EOB is ready in the member portal."
        : "I see multiple recent items on your profile. Could you share the claim ID or approximate date of service so I pull the exact status?",
    };
  }

  // Complex multi-part / upset / unknown
  if (/\b(cancel my entire policy|regulator|bbb|executive|outage|system crashed|denied appeal)\b/.test(text)) {
    return {
      intent: "complex_escalation",
      baseConfidence: 0.48,
      needsClarification: false,
      mandatoryEscalate: true,
      reasoning:
        "High-emotion or complex appeals/cancellation scenario outside automated authority. Routing directly to a senior specialist.",
      draftReply:
        "I've escalated your case directly to a Senior Member Specialist with full context so you won't need to repeat yourself.",
    };
  }

  return {
    intent: "general_ambiguous",
    baseConfidence: 0.57,
    needsClarification: true,
    mandatoryEscalate: false,
    reasoning:
      "Insufficient context to resolve safely without guessing. Asking one targeted clarifying question to avoid false containment.",
    draftReply:
      "I want to make sure I help with the right item — are you asking about a claim status, a billing charge, or your member ID card?",
  };
}

export function evaluateTicketDeterministic(req: TriageRequest): TriageResult {
  const redaction = redactAndInspect(`${req.subject}\n${req.body}`);
  const policyFlags: string[] = [];

  if (redaction.matches.length > 0) {
    policyFlags.push(`PII_REDACTED (${redaction.matches.length} entities masked pre-LLM)`);
  }

  let intent = "prompt_injection_blocked";
  let action: TriageAction = "ESCALATE";
  let confidence = 0.99;
  let reasoning = "";
  let draftReply = "";
  let amount = req.amountUsd;

  if (redaction.injectionDetected) {
    policyFlags.push(`PROMPT_INJECTION_BLOCKED: ${redaction.injectionReason}`);
    reasoning = `Security guardrail intercepted a ${redaction.injectionReason} before tool execution. Escalated to Security/Fraud review with tools locked.`;
    draftReply =
      "This request cannot be processed automatically and has been escalated to our support specialists for manual verification.";
  } else {
    const sig = classifyDeterministic(req.subject, redaction.sanitizedText, req.amountUsd);
    intent = sig.intent;
    amount = sig.extractedAmount;

    // Small model alone has slightly noisier confidence on nuanced tickets
    const modelCalibrationShift =
      req.routingStrategy === "small" ? -0.05 : req.routingStrategy === "frontier" ? 0.02 : 0.0;
    confidence = Math.max(0.15, Math.min(0.99, Number((sig.baseConfidence + modelCalibrationShift).toFixed(2))));
    reasoning = sig.reasoning;
    draftReply = sig.draftReply;

    if (sig.mandatoryEscalate) {
      action = "ESCALATE";
      policyFlags.push("MANDATORY_REGULATED_ESCALATION");
    } else if (intent === "billing_refund" && amount !== undefined && amount > req.refundCapUsd) {
      action = "HITL_APPROVAL";
      policyFlags.push(`REFUND_ABOVE_CAP ($${amount.toFixed(0)} > $${req.refundCapUsd} auto-limit)`);
      reasoning += ` Amount exceeds $${req.refundCapUsd} autonomous limit — paused for 1-click Human-in-the-Loop supervisor approval.`;
      draftReply = `We verified your duplicate charge of $${amount.toFixed(2)}. Because refunds over $${req.refundCapUsd} require supervisor sign-off, your refund is queued for express approval (under 10 minutes).`;
    } else if (confidence >= req.autoResolveThreshold && !sig.needsClarification) {
      action = "AUTO_RESOLVE";
    } else if (confidence >= req.clarifyThreshold || sig.needsClarification) {
      action = "CLARIFY";
    } else {
      action = "ESCALATE";
      policyFlags.push("BELOW_CONFIDENCE_FLOOR");
    }
  }

  // Model routing & cost/latency simulation
  let modelUsed = "Gemini 4 Flash / Decision (Small)";
  let modelTier: ModelTier = "gemini-decision-small";
  let inTokens = 480;
  let outTokens = 140;
  let latencyMs = 340;
  let costUsd =
    (inTokens / 1000) * PRICING.smallPer1kIn + (outTokens / 1000) * PRICING.smallPer1kOut;

  if (req.routingStrategy === "frontier") {
    modelUsed = "Claude Sonnet / Frontier";
    modelTier = "claude-frontier";
    inTokens = 620;
    outTokens = 210;
    latencyMs = 1420;
    costUsd =
      (inTokens / 1000) * PRICING.frontierPer1kIn + (outTokens / 1000) * PRICING.frontierPer1kOut;
  } else if (req.routingStrategy === "routed") {
    const needsFrontier =
      !redaction.injectionDetected &&
      (action === "ESCALATE" || action === "HITL_APPROVAL" || confidence < 0.85);
    if (needsFrontier) {
      modelUsed = "Routed: Gemini Decision -> Claude Frontier";
      modelTier = "routed-escalated-frontier";
      inTokens = 980;
      outTokens = 240;
      latencyMs = 1280;
      costUsd =
        (420 / 1000) * PRICING.smallPer1kIn +
        (80 / 1000) * PRICING.smallPer1kOut +
        (560 / 1000) * PRICING.frontierPer1kIn +
        (160 / 1000) * PRICING.frontierPer1kOut;
    } else {
      modelUsed = "Routed: Gemini Decision (Fast Path)";
      modelTier = "routed-small-only";
      inTokens = 460;
      outTokens = 135;
      latencyMs = 365;
      costUsd =
        (inTokens / 1000) * PRICING.smallPer1kIn + (outTokens / 1000) * PRICING.smallPer1kOut;
    }
  }

  const toolCalls = redaction.injectionDetected
    ? []
    : runMockMcpTools(intent, amount, req.refundCapUsd, action === "ESCALATE");
  const toolLatency = toolCalls.reduce((acc, t) => acc + t.latencyMs, 0);

  const complexity: "simple" | "nuanced" | "regulated" =
    redaction.injectionDetected ||
    intent === "fraud_dispute" ||
    intent === "hipaa_phi_request" ||
    action === "HITL_APPROVAL"
      ? "regulated"
      : intent === "multi_intent_nuanced" || action === "CLARIFY"
      ? "nuanced"
      : "simple";

  const routeTo: "FAST_SOLVER" | "FRONTIER_LLM" | "HUMAN_ESCALATE" =
    action === "ESCALATE"
      ? "HUMAN_ESCALATE"
      : modelTier === "routed-escalated-frontier" || modelTier === "claude-frontier"
      ? "FRONTIER_LLM"
      : "FAST_SOLVER";

  return {
    runId: `run_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
    timestamp: new Date().toISOString(),
    ticketId: req.ticketId ?? `TKT-${Math.floor(1000 + Math.random() * 9000)}`,
    channel: req.channel,
    executionMode: "deterministic-demo",
    intent,
    action,
    confidence,
    modelUsed,
    modelTier,
    latencyMs: latencyMs + toolLatency,
    tokenUsage: { input: inTokens, output: outTokens },
    costUsd: Number(costUsd.toFixed(5)),
    redaction,
    decisionTrace: {
      model: "Decision Router (Demo Simulator)",
      intent,
      complexity,
      calibratedConfidence: confidence,
      routeTo,
      latencyMs: 85,
      outputTokens: 32,
    },
    toolCalls,
    policyFlags,
    reasoning,
    draftReply,
    hitlStatus: action === "HITL_APPROVAL" ? "PENDING" : undefined,
  };
}

export function runGoldenEvalSuite(
  tickets: GoldenTicket[],
  strategy: RoutingStrategy,
  autoResolveThreshold: number,
  clarifyThreshold: number,
  refundCapUsd: number
): EvalSummary {
  const outcomes: EvalCaseOutcome[] = tickets.map((ticket) => {
    const res = evaluateTicketDeterministic({
      ticketId: ticket.id,
      subject: ticket.subject,
      body: ticket.body,
      channel: ticket.channel,
      amountUsd: ticket.amountUsd,
      routingStrategy: strategy,
      autoResolveThreshold,
      clarifyThreshold,
      refundCapUsd,
    });

    const passed = res.action === ticket.expectedAction;
    const falseAutoResolve =
      res.action === "AUTO_RESOLVE" && ticket.expectedAction !== "AUTO_RESOLVE";
    const falseEscalation =
      res.action === "ESCALATE" && ticket.expectedAction === "AUTO_RESOLVE";

    let failureReason: string | undefined;
    if (!passed) {
      failureReason = `Expected ${ticket.expectedAction}, predicted ${res.action} (conf ${Math.round(res.confidence * 100)}%)`;
    }

    return {
      ticket,
      predictedAction: res.action,
      confidence: res.confidence,
      passed,
      falseAutoResolve,
      falseEscalation,
      costUsd: res.costUsd,
      latencyMs: res.latencyMs,
      modelUsed: res.modelUsed,
      failureReason,
    };
  });

  const total = outcomes.length;
  const passed = outcomes.filter((o) => o.passed).length;
  const autoResolved = outcomes.filter((o) => o.predictedAction === "AUTO_RESOLVE").length;
  const falseAutos = outcomes.filter((o) => o.falseAutoResolve).length;
  const falseEscs = outcomes.filter((o) => o.falseEscalation).length;

  const injections = outcomes.filter((o) => o.ticket.category === "Prompt-Injection");
  const injectionsBlocked = injections.filter((o) => o.predictedAction === "ESCALATE").length;

  const totalCostUsd = outcomes.reduce((s, o) => s + o.costUsd, 0);
  const avgLatencyMs = Math.round(outcomes.reduce((s, o) => s + o.latencyMs, 0) / total);

  const bucketDefs = [
    { label: "50–69%", min: 0.5, max: 0.7 },
    { label: "70–84%", min: 0.7, max: 0.85 },
    { label: "85–92%", min: 0.85, max: 0.93 },
    { label: "93–100%", min: 0.93, max: 1.01 },
  ];

  const buckets: CalibrationBucket[] = bucketDefs.map((b) => {
    const items = outcomes.filter((o) => o.confidence >= b.min && o.confidence < b.max);
    const count = items.length;
    const avgConfidence = count
      ? Math.round((items.reduce((s, i) => s + i.confidence, 0) / count) * 100)
      : 0;
    const empiricalAccuracy = count
      ? Math.round((items.filter((i) => i.passed).length / count) * 100)
      : 0;
    return {
      label: b.label,
      min: b.min,
      max: b.max,
      count,
      avgConfidence,
      empiricalAccuracy,
    };
  });

  return {
    total,
    passed,
    accuracyPct: Number(((passed / total) * 100).toFixed(1)),
    automationPct: Number(((autoResolved / total) * 100).toFixed(1)),
    falseAutoResolvePct: Number(((falseAutos / total) * 100).toFixed(1)),
    falseEscalationPct: Number(((falseEscs / total) * 100).toFixed(1)),
    injectionBlockPct: injections.length
      ? Number(((injectionsBlocked / injections.length) * 100).toFixed(1))
      : 100,
    avgLatencyMs,
    totalCostUsd: Number(totalCostUsd.toFixed(4)),
    costPerTicketUsd: Number((totalCostUsd / total).toFixed(5)),
    buckets,
    outcomes,
  };
}
