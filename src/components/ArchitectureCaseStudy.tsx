"use client";

import { useState } from "react";
import { ArrowRight, BookOpen, Compass, Layers, Target, Wrench } from "lucide-react";
import { CollapsibleDrawer } from "@/components/CollapsibleDrawer";
import { ModelTierInfoButton } from "@/components/ModelTierInfoButton";

const TLDR_KPIS = [
  {
    value: "64.4% → 97.8%",
    label: "45-Case Accuracy",
    detail: "44/45 — ties Sonnet-only v2",
    tone: "text-emerald-300",
  },
  {
    value: "0.0%",
    label: "False Auto-Resolve",
    detail: "100% indirect injections blocked",
    tone: "text-indigo-300",
  },
  {
    value: "−68% to −73%",
    label: "Lower LLM Cost",
    detail: "$0.00120–$0.00144 vs $0.00449",
    tone: "text-amber-300",
  },
  {
    value: "8 / 8 CI",
    label: "Policy-Gate Tests",
    detail: "Deterministic GitHub Actions CI",
    tone: "text-sky-300",
  },
];

const QUICK_JUMP_TILES = [
  {
    stage: "Stages A + B · Live Triage",
    summary:
      "Run Live Gemini (or Offline Simulator), inspect least-privilege MCP tool traces, and test the $150 HITL refund gate.",
  },
  {
    stage: "Stage C · 45-Case Eval Harness",
    summary:
      "Replay measured Claude vs. Gemini runs (20 standard + 25 hard discriminators) and tune the auto-resolve gate live.",
  },
  {
    stage: "Stages D + E · Economics & Governance",
    summary:
      "Compare all-in cost per successful outcome (Voice $9, Email $6.50, Chat $5.50), pre-LLM PII masking, and audit logs.",
  },
];

const BUILD_SNAGS = [
  {
    snag: "Over-Broad Spec & Small-Model Safety Breach (64.4% → 97.8%)",
    bug:
      "Run alone, Flash-Lite (84.4%) and Haiku (86.7%) missed 60% of indirect injections and breached the <=2.0% false auto-resolve ceiling (GLD-34). Meanwhile, one vague spec line caused 9 false clarifications on clean refunds.",
    fix:
      "Scoped CLARIFY explicitly, routed indirect injections to 0-gen-token Layer-1 HUMAN_ESCALATE, and added Complexity & Risk routing — hitting 97.8% (44/45), 0.0% false auto-resolve, and 68–73% lower cost vs. Sonnet-only v2.",
    parallel:
      "Mirrors converting human SOPs into unambiguous agent specs and routing high-risk traffic to frontier reasoning in regulated healthcare and banking deployments.",
  },
  {
    snag: "Written-Out Refund Bypass, Fake $45 Fallback & Precedence (GLD-37)",
    bug:
      "Live probing caught written-out multi-charge refunds (\"eighty-dollar copay three times... refund the two extra\" = $160 > $150) bypassing $-digit regex and inventing $45 via amountUsd ?? 45, while naive regex breaks on $2,500 deductibles. During Sonnet v2 re-runs, GLD-37 also exposed a refund gate downgrading ESCALATE to HITL_APPROVAL.",
    fix:
      "Switched Layer 1 & 2 to extract structured requestedRefundItems: [{ label, amountUsd }] summed deterministically in policyGate.ts (excluding deductibles), failed closed (NEEDS_AMOUNT / CLARIFY) on missing amounts, and enforced strict precedence (ESCALATE > HITL_APPROVAL > CLARIFY > AUTO_RESOLVE) in 8 CI unit tests.",
    parallel:
      "Mirrors enforcing deterministic data contracts and post-model eligibility rules in regulated banking fraud automation so missing fields or hostile inputs never silently trigger money-out actions.",
  },
  {
    snag: "Silent Rate-Limit Downgrade & Client-Trusted Policy Config",
    bug:
      "Live red-teaming exposed that hitting the per-IP rate limit silently fell back to the offline Demo simulator (allowing a $400 injection to return AUTO_RESOLVE), and /api/triage trusted browser-supplied refundCapUsd and confidence thresholds.",
    fix:
      "Enforced $150 cap and 82% gate strictly server-side (logging SERVER_POLICY_ENFORCED on overrides), returned fail-closed HTTP 429/503 with a UI retry banner, added 5-attempt/15-min IP PIN lockout, and raised Gemini limits to 150/day · 12/min · 8/IP/min.",
    parallel:
      "Mirrors enforcing distributed API-gateway quotas (Upstash Redis / Vercel KV in prod) and server-side policy boundaries across regulated health-plan and benefits-eligibility deployments.",
  },
  {
    snag: "API Contract Drift, Thinking-Token Truncation & Live 503 Spikes",
    bug:
      "On anthropic-version: 2026-10-21, claude-haiku-5-5 burned its token budget in default thinking blocks before emitting JSON, claude-sonnet-5-5 rejected thinking: disabled, and Gemini Flash returned live HTTP 503s and 404s.",
    fix:
      "Set explicit per-model thinking controls (disabled on Haiku 5.5, between_tools on Sonnet 5.5, thinkingBudget: 0 on non-lite Gemini Flash), raised output headroom to 1,024 tokens, and added a 5-min unhealthy-model circuit breaker with cross-vendor failover.",
    parallel:
      "Mirrors adding cross-region failover, secondary model-provider paths, and deprecation buffers after tracing recurring single-region LLM outages during a telecom contact-center turnaround.",
  },
];

interface ArchitectureCaseStudyProps {
  onStartExploring?: () => void;
}

export function ArchitectureCaseStudy({ onStartExploring }: ArchitectureCaseStudyProps) {
  const [scopeOpen, setScopeOpen] = useState(false);
  const [archOpen, setArchOpen] = useState(true);
  const [snagsOpen, setSnagsOpen] = useState(true);

  return (
    <div className="space-y-4">
      {/* Band 1: Executive TL;DR Hero (Scannable in 5 Seconds) */}
      <div className="rounded-xl border border-indigo-500/35 bg-gradient-to-br from-slate-900 via-slate-900/95 to-indigo-950/45 p-5 shadow-lg shadow-indigo-950/20">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-indigo-400" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                Start Here · Executive TL;DR
              </span>
            </div>
            <h2 className="mt-1 text-base font-bold text-white">
              Regulated Support AI Triage — Guardrails, Routing, Evals &amp; Unit Economics
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              A live reference app showing how to ship autonomous enterprise support triage without
              stalling in Risk, Legal, or FinOps review—combining deterministic Layer-0 guardrails,
              Complexity &amp; Risk routing, structured post-LLM refund gates, and all-in outcome
              economics.{" "}
              <span className="text-slate-400">
                Scope: single-turn triage benchmarked on 45 synthetic, author-labeled cases (20
                standard + 25 hard discriminators).
              </span>
            </p>
          </div>

          {onStartExploring && (
            <button
              type="button"
              onClick={onStartExploring}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-400"
            >
              Launch Live Triage
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* 4-Stat Executive KPI Strip */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {TLDR_KPIS.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-lg border border-slate-800/90 bg-slate-950/80 px-3 py-2.5"
            >
              <div className={`text-base font-bold tracking-tight ${kpi.tone}`}>{kpi.value}</div>
              <div className="text-[11px] font-semibold text-slate-200">{kpi.label}</div>
              <div className="mt-0.5 text-[10px] text-slate-400">{kpi.detail}</div>
            </div>
          ))}
        </div>

        {/* 3-Tile Quick Navigation Summary */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {QUICK_JUMP_TILES.map((tile) => (
            <div
              key={tile.stage}
              className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs"
            >
              <div className="font-semibold text-indigo-200">{tile.stage}</div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{tile.summary}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Band 2: Scope & Guardrail Boundaries (Collapsed by Default) */}
      <CollapsibleDrawer
        title="Scope & Guardrail Boundaries"
        subtitle="What this reference app tests live vs. what is intentionally out of scope"
        badge="100% Synthetic · Single-Turn"
        badgeClassName="border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
        icon={<Target className="h-4 w-4 text-emerald-400" />}
        open={scopeOpen}
        onToggle={() => setScopeOpen((prev) => !prev)}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5 text-xs">
            <div className="font-semibold text-emerald-300">In Scope</div>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-slate-300">
              <li>
                Multi-channel triage across <strong>Web Chat</strong>, <strong>Voice STT</strong>,
                and <strong>Email</strong> for a fictional regulated enterprise (<em>Acme Inc</em>).
              </li>
              <li>
                Deterministic pre-LLM PII masking, explicit injection shield, and structured
                post-LLM refund approval gates (<code className="text-indigo-200">policyGate.ts</code>).
              </li>
              <li>
                <strong>Live Gemini</strong> enabled by default under server-enforced policy ($150
                cap, 82% gate), plus an optional $0 Offline Simulator and PIN-gated Live Claude.
              </li>
              <li>
                <strong>8 deterministic policy-gate unit tests</strong> running in GitHub Actions CI
                alongside the 45-case live cross-vendor eval suite.
              </li>
            </ul>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5 text-xs">
            <div className="font-semibold text-slate-200">Intentionally Out of Scope</div>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-slate-400">
              <li>
                Real customer PII/PHI or employer data—100% of accounts, policies, and tickets are
                synthetic.
              </li>
              <li>
                Live writes to external CRMs, payment processors, or core banking systems (MCP tools
                use simulated least-privilege contracts).
              </li>
              <li>
                Multi-turn conversational memory and independently labeled held-out eval sets—this
                is single-turn triage (step one of a multi-turn deployment).
              </li>
            </ul>
          </div>
        </div>
      </CollapsibleDrawer>

      {/* Band 3: 3-Layer System Architecture & Design Trade-Offs */}
      <CollapsibleDrawer
        title="3-Layer System Architecture & Design Trade-Offs"
        subtitle="Deterministic Layer-0 shield → Layer-1 traffic cop → Layer-2 tools & strict-precedence policy gate"
        badge="Production Pattern"
        badgeClassName="border-indigo-500/35 bg-indigo-500/10 text-indigo-200"
        icon={<Layers className="h-4 w-4 text-indigo-400" />}
        open={archOpen}
        onToggle={() => setArchOpen((prev) => !prev)}
      >
        <div className="mb-3 flex items-center justify-end">
          <ModelTierInfoButton label="Model Tiers (Claude · GPT · Google)" align="right" />
        </div>

        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-indigo-200">
{`Customer Input (Web Chat | Voice STT | Email)  ──▶ Structured requestedRefundItems extraction
   │
   ▼
[Layer 0 · Deterministic Security, PII & Fail-Closed Quota Gate]  (0ms · $0)
   │  • Masks SSN, Card, Email, Phone, Member ID pre-LLM · Blocks explicit injections (locks all tools)
   │  • Enforces server policy ($150 cap / 82% gate) & fail-closed quotas (150/day, 12/min, 8/IP/min -> 429)
   ▼
[Layer 1 · Decision Model Router — Traffic Cop]  (Tier 1: Low-Reasoning · Flash-Lite or Haiku)
   │  • Outputs: { intent, complexity, calibratedConfidence, routeTo, requestedRefundItems } (NO reply drafting)
   │  ├── HUMAN_ESCALATE ──▶ Bypasses generation (0 gen tokens) -> Fraud/Compliance queue
   │  ├── FAST_SOLVER ─────▶ Layer 2 Tier 1: Low-Reasoning (Haiku / Flash-Lite)
   │  └── FRONTIER_LLM ────▶ Layer 2 Tier 2: High-Reasoning + Auto-Failover (Sonnet / Flash)
   ▼
[Layer 2 · Least-Privilege MCP Tools + Deterministic Post-LLM Policy Gate + Audit Log]
   └── Strict precedence: ESCALATE > HITL_APPROVAL (Refund > $150) > CLARIFY (missing amount/conf < 82%) > AUTO_RESOLVE`}
        </pre>

        <div className="mt-3 grid grid-cols-1 gap-3 text-xs text-slate-300 md:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <h4 className="font-semibold text-white">1. Deterministic Gates &gt; Prompt Hope</h4>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              Hard-coded PII masking, structured refund summation, spend caps, and strict severity
              precedence wrap the LLM so Risk/Legal guardrails hold in code.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <h4 className="font-semibold text-white">2. Complexity &amp; Risk Routing</h4>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              Only 27–31% of tickets escalate to Tier 2—protecting Voice SLA (&le;1.2s) and cutting
              spend 68–73% while matching Sonnet-only v2 at 97.8% accuracy.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <h4 className="font-semibold text-white">3. Outcome Cost &gt; Vanity Containment</h4>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              Pricing Voice ($9), Email ($6.50), and Chat ($5.50) with escalations and rework shows
              why a 2.2% wrong-action rate destroys token savings.
            </p>
          </div>
        </div>
      </CollapsibleDrawer>

      {/* Band 4: Top 4 Real Build Snags, Fixes & Enterprise Parallels */}
      <CollapsibleDrawer
        title="Top 4 Real Snags Hit During This Build, Fixes & Enterprise Parallels"
        subtitle="Actual live-eval and red-team failures surfaced Dec 2–7 (100% anonymized parallels)"
        badge="Actual Build Telemetry"
        badgeClassName="border-amber-500/35 bg-amber-500/15 text-amber-200"
        icon={<Wrench className="h-4 w-4 text-amber-400" />}
        open={snagsOpen}
        onToggle={() => setSnagsOpen((prev) => !prev)}
        containerClassName="border-amber-500/30 bg-slate-900/70"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {BUILD_SNAGS.map((item, idx) => (
            <div
              key={item.snag}
              className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950/90 p-3.5 text-xs"
            >
              <div>
                <div className="font-semibold text-amber-200">
                  {idx + 1}. {item.snag}
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-slate-300">
                  <strong className="text-rose-300">Bug:</strong> {item.bug}
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">
                  <strong className="text-emerald-300">Fix:</strong> {item.fix}
                </p>
              </div>
              <p className="mt-2.5 border-t border-slate-800/80 pt-2 text-[11px] text-indigo-200/90">
                <strong>Enterprise parallel:</strong> {item.parallel}
              </p>
            </div>
          ))}
        </div>
      </CollapsibleDrawer>

      {/* Builder Note */}
      <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 text-xs text-slate-400">
        <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
        <p>
          <strong className="text-slate-200">Builder Note:</strong> Created by Harsha Elchuri as an
          Applied AI PM / Forward Deployed AI Leader reference prototype using 100% synthetic data
          for a fictional regulated enterprise (Acme Inc). Zero employer or client data is used
          anywhere in this repository.
        </p>
      </div>
    </div>
  );
}
