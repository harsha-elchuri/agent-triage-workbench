"use client";

import { BookOpen, Film, Layers, Wrench } from "lucide-react";

const BUILD_SNAGS = [
  {
    snag: "Next.js Critical Security Advisory (CVE-2025-66478)",
    whatHappened:
      "Initial scaffold pulled next@15.3.3, flagging a critical vulnerability that Vercel blocks at deploy time.",
    workaround:
      "Upgraded immediately to next@16.4.6 + react@19.3.0 (0 npm vulnerabilities) and verified a clean production build.",
    realWorldMatch:
      "Mirrors running pre-launch security & compliance release gates directly with Risk/Security teams on regulated banking and healthcare deployments (FIS & Florida Blue).",
  },
  {
    snag: "Model Deprecation on New API Keys (404 on gemini-2.5-flash-lite)",
    whatHappened:
      "Hardcoded model IDs returned HTTP 404 for newly provisioned Google AI Studio keys during live smoke testing.",
    workaround:
      "Queried the live /models endpoint, migrated to gemini-3.5-flash-lite and gemini-3.5-flash, and decoupled routing tiers from static model assumptions.",
    realWorldMatch:
      "Mirrors delaying a telecom launch by 2 weeks (Astound) to upgrade off a soon-to-be-deprecated model rather than risking a forced post-launch migration.",
  },
  {
    snag: "Thinking-Model Token Budget Truncation (maxOutputTokens: 120)",
    whatHappened:
      "gemini-3.5-flash-lite consumed internal reasoning tokens before emitting JSON, truncating the contract and triggering silent fallback.",
    workaround:
      "Raised output headroom to 1,024 tokens and added resilient JSON block extraction so internal reasoning never breaks structured tool/routing schemas.",
    realWorldMatch:
      "Mirrors tracing silent production agent failures to underlying data/platform mechanics instead of guessing from top-level symptoms (Lumelight).",
  },
  {
    snag: "Live Frontier Model 503 UNAVAILABLE Spike",
    whatHappened:
      "During live end-to-end verification, the primary Layer-2 Frontier model (gemini-3.5-flash) returned HTTP 503 due to high demand.",
    workaround:
      "Added an automatic 3-tier failover chain (gemini-3.5-flash -> gemini-3.1-pro-preview -> gemini-3.5-flash-lite) that logs MODEL_FAILOVER directly in the trace so service never drops.",
    realWorldMatch:
      "Mirrors adding cross-region failover and a secondary model-provider path to my enterprise deployment handbook after tracing recurring LLM outages to a single Azure region (Astound).",
  },
  {
    snag: "Channel-Blind UX & Uncapped Public API Exposure",
    whatHappened:
      "v1 treated Voice, Chat, and Email identically (with a manual refund field) and lacked server-side spend caps for public recruiter traffic.",
    workaround:
      "Refactored to channel-first adaptive inputs with auto-extracted refund amounts, per-channel latency SLAs (Voice <= 1.2s), and a 50/day · 5/min · 1,500-char guardrail with automatic $0 Demo fallback.",
    realWorldMatch:
      "Mirrors setting channel-specific experience contracts and cost-per-successful-outcome guardrails across voice IVR, web chat, and document intelligence (Florida Blue & Lumelight).",
  },
];

export function ArchitectureCaseStudy() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Layers className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            System Architecture &amp; Design Trade-Offs (3-Layer Production Pattern)
          </h2>
        </div>

        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-indigo-200">
{`Customer Input (Web Chat | Voice STT | Email)  ──▶ Auto-extracts refund $ from utterance
   │
   ▼
[Layer 0 · Deterministic Security, PII & Spend Gate]  (0ms · $0)
   │  • Masks SSN, Card, Email, Phone, Member ID pre-LLM
   │  • Blocks prompt injections (locks all tools) · Enforces 50/day & 5/min Free-Tier cap
   ▼
[Layer 1 · Decision Model Router — Traffic Cop]  (gemini-3.5-flash-lite · ~700ms · JSON only)
   │  • Outputs: { intent, complexity, calibratedConfidence, routeTo } (NO reply drafting)
   │  ├── HUMAN_ESCALATE ──▶ Bypasses generation (0 gen tokens) -> Fraud/Compliance queue
   │  ├── FAST_SOLVER ─────▶ Layer 2 Fast Path (gemini-3.5-flash-lite)
   │  └── FRONTIER_LLM ────▶ Layer 2 Frontier + Auto-Failover (3.5-flash -> 3.1-pro -> 3.5-flash-lite)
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
              for 100% deterministic compliance guarantees that pass bank/payer Risk reviews.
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
