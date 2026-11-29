"use client";

import { BookOpen, Film, Layers } from "lucide-react";

export function ArchitectureCaseStudy() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Layers className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            System Architecture &amp; Design Trade-Offs
          </h2>
        </div>

        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-indigo-200">
{`Customer Ticket (Chat / Voice / Email)
   │
   ▼
[1. Deterministic Security & PII Gate]  ──▶ Injection detected? ──▶ ESCALATE (All tools locked)
   │  (Masks SSN, Card, Email, Phone, Member ID pre-LLM)
   ▼
[2. Fast Calibrated Classifier (Gemini Decision / Flash)]
   │  ├── High Confidence (>= Threshold) + Safe Policy ──▶ Fast Path ($0.00015/1K in)
   │  └── Low Confidence / Complex / Refund > Cap ───────▶ Escalate to Frontier (Claude Sonnet)
   ▼
[3. Least-Privilege MCP Tool Layer]
   │  lookup_account() · search_policy_kb() · check_refund_eligibility() · create_escalation_ticket()
   ▼
[4. Post-LLM Policy Gate & Immutable Audit Log]
   └── AUTO_RESOLVE  |  CLARIFY  |  HITL_APPROVAL (Refund > $150)  |  ESCALATE (Fraud / HIPAA)`}
        </pre>

        <div className="mt-4 grid grid-cols-1 gap-4 text-xs text-slate-300 md:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h3 className="font-semibold text-white">Trade-off 1: Deterministic Gates vs. Pure Agent Autonomy</h3>
            <p className="mt-1">
              <strong>Chose:</strong> Hard-coded PII masking, injection blocking, and refund caps
              wrapping the LLM. <strong>Gave up:</strong> Slightly more engineering boilerplate for
              100% deterministic compliance guarantees that pass bank/payer Risk reviews.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h3 className="font-semibold text-white">Trade-off 2: Confidence Routing vs. Single Frontier Model</h3>
            <p className="mt-1">
              <strong>Chose:</strong> Small/Decision model first, escalating only ambiguous or
              high-stakes cases to a frontier model. <strong>Result:</strong> Cuts LLM token cost
              ~60–75% while preserving frontier accuracy where overturn risk is highest.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h3 className="font-semibold text-white">Trade-off 3: All-In Outcome Cost vs. Vanity Containment</h3>
            <p className="mt-1">
              <strong>Chose:</strong> Pricing every ticket with escalations AND overturn rework
              included. <strong>Why:</strong> High containment with a 5% wrong-action rate destroys
              ROI and trust; tying evals directly to unit economics exposes false wins immediately.
            </p>
          </div>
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
            <strong>0:00–0:20 (Hook):</strong> &ldquo;Most enterprise AI demos stop at a chatbot prompt.
            In regulated banking and healthcare, 40% of agent projects stall because they lack evals,
            unit economics, and guardrails. I built this live Agent Triage Workbench to show how I
            architect all five layers.&rdquo;
          </li>
          <li>
            <strong>0:20–0:55 (Live Triage + Guardrails):</strong> Click the <em>PII-Sensitive</em>{" "}
            and <em>Refund-Cap ($640)</em> presets. Show SSN/card redaction happening pre-LLM, the
            MCP tool trace, and the 1-click Supervisor HITL gate — then fire the{" "}
            <em>Prompt-Injection</em> preset to show tools locked before execution.
          </li>
          <li>
            <strong>0:55–1:30 (30-Case Golden Eval Harness):</strong> Switch to <em>Eval Harness</em>{" "}
            and drag the confidence threshold slider live to demonstrate the automation vs.
            false-auto-resolve guardrail trade-off and calibration buckets.
          </li>
          <li>
            <strong>1:30–2:00 (Unit Economics &amp; Close):</strong> Switch to <em>Unit Economics</em>{" "}
            and show Confidence-Routed Hybrid beating both Manual and Frontier-Only on{" "}
            <em>All-In Cost per Successful Outcome</em>. Close with: &ldquo;This mirrors the exact
            eval and earned-autonomy playbook I&rsquo;ve shipped in regulated enterprise deployments.&rdquo;
          </li>
        </ol>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400">
        <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
        <p>
          <strong className="text-slate-200">Builder Note:</strong> Created by Harsha Elchuri as an
          Applied AI PM / Forward Deployed AI Leader reference prototype using 100% synthetic data
          for a fictional regulated enterprise (AegisCare Financial). Zero employer or client data is
          used anywhere in this repository.
        </p>
      </div>
    </div>
  );
}
