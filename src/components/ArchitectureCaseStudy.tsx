"use client";

import { ArrowRight, BookOpen, Compass, Film, HelpCircle, Layers, Target, Wrench } from "lucide-react";
import { ModelTierInfoButton } from "@/components/ModelTierInfoButton";

const BUILD_SNAGS = [
  {
    snag: "Live Escalation Model 503 UNAVAILABLE Spike",
    whatHappened:
      "During live end-to-end verification, the primary Layer-2 Frontier-tier model (gemini-3.5-flash) returned HTTP 503 due to high demand.",
    workaround:
      "Added an automatic 3-tier failover chain (gemini-3.5-flash -> gemini-3.1-pro-preview -> gemini-3.5-flash-lite) that logs MODEL_FAILOVER directly in the trace so service never drops.",
    realWorldMatch:
      "Mirrors adding cross-region failover and a secondary model-provider path to my enterprise deployment handbook after tracing recurring LLM outages to a single Azure region (Astound).",
  },
  {
    snag: "Thinking-Model Token Budget Truncation (maxOutputTokens: 120)",
    whatHappened:
      "gemini-3.5-flash-lite consumed internal reasoning tokens before emitting JSON, truncating the routing contract and triggering silent fallback.",
    workaround:
      "Raised output headroom to 1,024 tokens and added resilient JSON block extraction so internal reasoning never breaks structured tool/routing schemas.",
    realWorldMatch:
      "Mirrors tracing silent production agent failures to underlying data/platform mechanics instead of guessing from top-level symptoms (Lumelight).",
  },
  {
    snag: "Model Deprecation on New API Keys (404 on gemini-2.5-flash-lite)",
    whatHappened:
      "Hardcoded model IDs returned HTTP 404 for newly provisioned Google AI Studio keys during live smoke testing.",
    workaround:
      "Queried the live /models endpoint, migrated to gemini-3.5-flash-lite (Tier-1 Fast) and gemini-3.5-flash (Tier-2 Frontier), and decoupled routing tiers from static model assumptions.",
    realWorldMatch:
      "Mirrors delaying a telecom launch by 2 weeks (Astound) to upgrade off a soon-to-be-deprecated model rather than risking a forced post-launch migration.",
  },
  {
    snag: "Channel-Blind UX, Public API Caps & Serverless Cold-Start State",
    whatHappened:
      "v1 treated Voice, Chat, and Email identically (with a manual refund field) and lacked server-side spend caps for public traffic; meanwhile, module-level in-memory counters reset across Vercel serverless cold starts.",
    workaround:
      "Refactored to channel-first adaptive inputs with auto-extracted refund amounts, per-channel latency SLAs (Voice <= 1.2s), and a 50/day · 5/min · 3/IP/min · 1,500-char guardrail with automatic $0 Demo fallback (intentional $0 hobby circuit breaker; enterprise prod swaps the in-memory Map for a distributed Upstash Redis / Vercel KV sliding window).",
    realWorldMatch:
      "Mirrors setting channel-specific experience contracts, distributed gateway quotas, and cost-per-successful-outcome guardrails across voice IVR, web chat, and document intelligence (Florida Blue & Lumelight).",
  },
];

const QUESTIONS_ANSWERED = [
  {
    question: "When should an AI agent auto-resolve vs. clarify vs. escalate to a human?",
    where: "Live Triage (Stages A+B)",
    detail:
      "Tests confidence thresholds, multi-intent routing, and 1-click Human-in-the-Loop (HITL) approval for high-value refunds above $150.",
  },
  {
    question: "How do we stop PII leaks and prompt injections before they hit an LLM or tool?",
    where: "Live Triage + Governance & Audit (Stage E)",
    detail:
      "Demonstrates deterministic Layer-0 PII masking (SSN, cards, emails, member IDs), injection blocking that locks MCP tools, and a session decision audit log (in-memory demo; append-only store in prod).",
  },
  {
    question: "What happens to accuracy, Voice SLA (≤1.2s), and false auto-resolves if we tune thresholds?",
    where: "45-Case Eval Harness (Stage C)",
    detail:
      "Lets you drag the auto-resolve confidence gate across 45 golden tickets (20 standard + 25 hard discriminators across Chat, Voice, Email) and compare deterministic simulator vs. measured cross-vendor LLM benchmarks.",
  },
  {
    question: "Does a hybrid Decision-Model + Frontier stack actually beat Frontier-only or human support on ROI?",
    where: "Unit Economics (Stage D)",
    detail:
      "Models All-In Cost per Successful Outcome (LLM + infra + escalated human review + overturn rework) per channel instead of vanity containment rates.",
  },
];

interface ArchitectureCaseStudyProps {
  onStartExploring?: () => void;
}

export function ArchitectureCaseStudy({ onStartExploring }: ArchitectureCaseStudyProps) {
  return (
    <div className="space-y-6">
      {/* Executive Context: What It Does, Scope & Questions Answered */}
      <div className="rounded-xl border border-indigo-500/30 bg-gradient-to-br from-slate-900 via-slate-900/95 to-indigo-950/40 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-indigo-400" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                Start Here · Executive Context
              </span>
            </div>
            <h2 className="mt-1.5 text-base font-bold text-white">
              What Agent Triage Workbench Does
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              An interactive reference architecture showing how to ship a{" "}
              <strong className="text-white">production-grade, regulated enterprise support agent</strong>{" "}
              (banking / healthcare-style workflows) without stalling in Risk, Legal, or FinOps review.
              It walks through all five pillars—deterministic guardrails, multi-model Decision Routing,
              least-privilege MCP tools with HITL approvals, a 45-case golden eval harness (20
              standard + 25 hard discriminators), and all-in unit economics.
            </p>
          </div>

          {onStartExploring && (
            <button
              onClick={onStartExploring}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-400"
            >
              Launch Live Triage
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Scope */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Target className="h-3.5 w-3.5" />
              In Scope
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-300">
              <li>
                Multi-channel support triage across <strong>Web Chat</strong>,{" "}
                <strong>Voice STT</strong>, and <strong>Email</strong> for a fictional regulated
                enterprise (<em>Acme Inc</em>).
              </li>
              <li>
                Deterministic pre-LLM PII redaction, prompt-injection shield, and policy-gated refund
                approvals.
              </li>
              <li>
                Zero-spend deterministic Demo Mode out of the box (plus optional server-side Live
                Gemini / Anthropic API mode).
              </li>
            </ul>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-slate-200">
              <Target className="h-3.5 w-3.5 text-slate-400" />
              Intentionally Out of Scope
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-400">
              <li>
                Real customer PII/PHI or employer data—100% of accounts, policies, and tickets are
                synthetic.
              </li>
              <li>
                Live writes to external CRMs, payment processors, or core banking systems (MCP tools
                are simulated with least-privilege contracts).
              </li>
              <li>
                Multi-turn conversational memory—focused specifically on single-turn triage, routing,
                evals, and economics.
              </li>
            </ul>
          </div>
        </div>

        {/* Questions It's Built to Answer */}
        <div className="mt-4">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <HelpCircle className="h-3.5 w-3.5 text-indigo-400" />
            What Kind of Questions Is This Built For?
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {QUESTIONS_ANSWERED.map((item) => (
              <div
                key={item.question}
                className="rounded-lg border border-slate-800/90 bg-slate-950/70 p-3 text-xs"
              >
                <div className="font-semibold text-white">&ldquo;{item.question}&rdquo;</div>
                <p className="mt-1 text-slate-300">{item.detail}</p>
                <div className="mt-1.5 text-[11px] font-medium text-indigo-300">
                  → Explore in: {item.where}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              System Architecture &amp; Design Trade-Offs (3-Layer Production Pattern)
            </h2>
          </div>
          <ModelTierInfoButton label="Model Tiers (Claude · GPT · Google)" align="right" />
        </div>

        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-indigo-200">
{`Customer Input (Web Chat | Voice STT | Email)  ──▶ Auto-extracts refund $ from utterance
   │
   ▼
[Layer 0 · Deterministic Security, PII & Spend Gate]  (0ms · $0)
   │  • Masks SSN, Card, Email, Phone, Member ID pre-LLM
   │  • Blocks prompt injections (locks all tools) · Enforces 50/day & 5/min Free-Tier cap
   ▼
[Layer 1 · Decision Model Router — Traffic Cop]  (Tier 1: Low-Reasoning · $0 Free Tier)
   │  • Outputs: { intent, complexity, calibratedConfidence, routeTo } (NO reply drafting)
   │  ├── HUMAN_ESCALATE ──▶ Bypasses generation (0 gen tokens) -> Fraud/Compliance queue
   │  ├── FAST_SOLVER ─────▶ Layer 2 Tier 1: Low-Reasoning (Haiku / GPT-mini / Flash-Lite)
   │  └── FRONTIER_LLM ────▶ Layer 2 Tier 2: High-Reasoning + Auto-Failover (Sonnet / GPT-5 / Flash-Pro)
   ▼
[Layer 2 · Least-Privilege MCP Tools + Post-LLM Policy Gate + Per-Channel Audit Log]
   └── AUTO_RESOLVE  |  CLARIFY  |  HITL_APPROVAL (Refund > $150)  |  ESCALATE`}
        </pre>

        <div className="mt-4 grid grid-cols-1 gap-4 text-xs text-slate-300 md:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h3 className="font-semibold text-white">
              Trade-off 1: Deterministic Gates vs. Pure Agent Autonomy
            </h3>
            <p className="mt-1">
              <strong>Chose:</strong> Hard-coded PII masking, injection blocking, spend caps, and
              refund limits wrapping the LLM. <strong>Gave up:</strong> Slightly more boilerplate
              for deterministic compliance guardrails on explicit rules that stand up to bank/payer Risk reviews.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h3 className="font-semibold text-white">
              Trade-off 2: Decision Model Traffic Cop vs. Single Frontier Model
            </h3>
            <p className="mt-1">
              <strong>Chose:</strong> Dedicated Layer-1 Decision Model routing simple intents to a
              fast solver and escalating only nuanced/multi-intent cases. <strong>Result:</strong>{" "}
              Protects Voice SLA (`&le;1.2s`) and cuts LLM spend while keeping frontier reasoning
              where overturn risk is highest.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h3 className="font-semibold text-white">
              Trade-off 3: Per-Channel Outcome Cost vs. Vanity Containment
            </h3>
            <p className="mt-1">
              <strong>Chose:</strong> Pricing Voice (`$9`), Email (`$6.50`), and Chat (`$5.50`)
              separately with escalations and rework included. <strong>Why:</strong> High
              containment with a 5% wrong-action rate destroys ROI and trust.
            </p>
          </div>
        </div>
      </div>

      {/* Real Build Snags & Enterprise Parallels */}
      <div className="rounded-xl border border-amber-500/30 bg-slate-900/70 p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Real Snags Hit During This Build, Workarounds &amp; Enterprise Parallels
            </h3>
          </div>
          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
            Actual Build Telemetry
          </span>
        </div>

        <div className="space-y-3">
          {BUILD_SNAGS.map((item, idx) => (
            <div
              key={item.snag}
              className="rounded-lg border border-slate-800 bg-slate-950/90 p-3.5 text-xs"
            >
              <div className="font-semibold text-amber-200">
                {idx + 1}. {item.snag}
              </div>
              <div className="mt-1.5 grid grid-cols-1 gap-2 text-slate-300 md:grid-cols-2">
                <p>
                  <strong className="text-slate-100">What happened:</strong> {item.whatHappened}
                </p>
                <p>
                  <strong className="text-emerald-300">How we solved it:</strong> {item.workaround}
                </p>
              </div>
              <p className="mt-2 border-t border-slate-800/80 pt-2 text-[11px] text-indigo-200">
                <strong>Real-world parallel:</strong> {item.realWorldMatch}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* 2-Minute Outreach Demo Script */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Film className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            2-Minute Outreach Demo Script (Record in Google Vids)
          </h3>
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-xs text-slate-300">
          <li>
            <strong>0:00–0:20 (Hook):</strong> &ldquo;Most enterprise AI demos stop at a chatbot
            prompt. In regulated banking and healthcare, 40% of agent projects stall because they
            lack Decision Model routing, per-channel evals, unit economics, and guardrails. I built
            this live Agent Triage Workbench to show how I architect all five layers.&rdquo;
          </li>
          <li>
            <strong>0:20–0:55 (Live Triage + Decision Model + Guardrails):</strong> Pick{" "}
            <em>Voice Transcript</em>, run the <em>Frontier LLM Path</em> (negated fraud + two
            intents) to show Layer 1 Decision Model routing and automatic failover, then fire{" "}
            <em>Refund-Cap ($640)</em> for the 1-click Supervisor HITL gate and{" "}
            <em>Prompt-Injection</em> to show tools locked before execution.
          </li>
          <li>
            <strong>0:55–1:30 (Per-Channel Eval Harness):</strong> Switch to{" "}
            <em>30-Case Eval Harness</em>, filter by <em>Voice</em> (`&le;1.2s` SLA) vs.{" "}
            <em>Chat</em>, drag the confidence slider, and click a <em>(i) Math</em> button to show
            live formula transparency.
          </li>
          <li>
            <strong>1:30–2:00 (Unit Economics &amp; Close):</strong> Switch to{" "}
            <em>Unit Economics</em>, toggle <em>Voice IVR ($9/call)</em> vs.{" "}
            <em>Web Chat ($5.50)</em>, and close with: &ldquo;This mirrors the exact eval, failover,
            and earned-autonomy playbook I&rsquo;ve shipped in regulated enterprise deployments.&rdquo;
          </li>
        </ol>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400">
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
