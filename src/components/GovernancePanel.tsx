"use client";

import { Fragment, useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Code2,
  FileCheck2,
  Lock,
  Shield,
  ShieldCheck,
} from "lucide-react";
import { CollapsibleDrawer } from "@/components/CollapsibleDrawer";
import {
  getHistoryScopeLabel,
  HistoryScopeFilter,
  sliceAuditRuns,
} from "@/components/HistoryScopeFilter";
import type { HistoryScope, TriageResult } from "@/lib/types";

interface Props {
  auditLog: TriageResult[];
  layer1EscalationThreshold: number;
  autoResolveThreshold: number;
  refundCapUsd: number;
  setRefundCapUsd: (v: number) => void;
  historyScope: HistoryScope;
  setHistoryScope: (s: HistoryScope) => void;
  onGoToTriage: () => void;
}

export function GovernancePanel({
  auditLog,
  layer1EscalationThreshold,
  autoResolveThreshold,
  refundCapUsd,
  setRefundCapUsd,
  historyScope,
  setHistoryScope,
  onGoToTriage,
}: Props) {
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  // Uniform collapsible drawers (all collapsed by default, matching Stages C & D)
  const [openAuditLog, setOpenAuditLog] = useState(false);
  const [openSecurityPosture, setOpenSecurityPosture] = useState(false);
  const [openDeploymentNote, setOpenDeploymentNote] = useState(false);

  const visibleAuditLog = useMemo(
    () => sliceAuditRuns(auditLog, historyScope),
    [auditLog, historyScope]
  );

  const effectiveScopeLabel =
    historyScope === "golden" ? "Full History" : getHistoryScopeLabel(historyScope);

  return (
    <div className="space-y-4">
      {/* Runtime Policy Controls (Always Visible Top Bar) */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Runtime Policy Controls (Enforced Deterministically Outside the LLM)
            </h2>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="text-slate-400">
              Autonomous Refund Cap: <strong className="text-amber-300">${refundCapUsd}</strong>
            </span>
            <input
              type="range"
              min={50}
              max={500}
              step={25}
              value={refundCapUsd}
              onChange={(e) => setRefundCapUsd(Number(e.target.value))}
              className="w-36 accent-amber-400"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <HistoryScopeFilter
            scope={historyScope}
            onChange={setHistoryScope}
            totalRuns={auditLog.length}
            includeGolden={false}
          />
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            <span className="rounded-full border border-purple-500/35 bg-purple-500/10 px-2.5 py-0.5 text-purple-200">
              L1 Routing: <strong>{Math.round(layer1EscalationThreshold * 100)}% default</strong>
            </span>
            <span className="rounded-full border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-0.5 text-indigo-200">
              Auto-Resolve Gate: <strong>{Math.round(autoResolveThreshold * 100)}%</strong>
            </span>
            <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-amber-200">
              Spend Caps: <strong>50/day Gemini · PIN + 20/day Claude</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Drawer 1: Session Decision Audit Log */}
      <CollapsibleDrawer
        title="Session Decision Audit Log"
        subtitle={`In-memory demo (append-only store in prod) · Scope: ${effectiveScopeLabel} (${visibleAuditLog.length} of ${auditLog.length} ${
          auditLog.length === 1 ? "run" : "runs"
        } shown). Click any row to inspect exact Layer 1 & Layer 2 prompts.`}
        badge={`${visibleAuditLog.length} ${visibleAuditLog.length === 1 ? "Run" : "Runs"}`}
        badgeClassName={
          visibleAuditLog.length > 0
            ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
            : "border-slate-700 bg-slate-800 text-slate-400"
        }
        icon={<ShieldCheck className="h-4 w-4 text-emerald-400" />}
        open={openAuditLog}
        onToggle={() => setOpenAuditLog((v) => !v)}
      >
        {auditLog.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-800 bg-slate-950/60 px-4 py-4">
            <p className="text-xs text-slate-400">
              Run any ticket on the Live Triage tab to populate the session decision audit log
              (in-memory demo; append-only store in prod).
            </p>
            <button
              type="button"
              onClick={onGoToTriage}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
            >
              Go to Live Triage <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="w-6 pb-2" />
                  <th className="pb-2 pr-3">Time</th>
                  <th className="pb-2 pr-3">Channel</th>
                  <th className="pb-2 pr-3">Ticket</th>
                  <th className="pb-2 pr-3">Action</th>
                  <th className="pb-2 pr-3">HITL</th>
                  <th className="pb-2 pr-3">PII Masked</th>
                  <th className="pb-2 pr-3">Model</th>
                  <th className="pb-2">Policy Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {visibleAuditLog.map((r) => {
                  const isExpanded = expandedRunId === r.runId;
                  return (
                    <Fragment key={r.runId}>
                      <tr
                        onClick={() => setExpandedRunId(isExpanded ? null : r.runId)}
                        className="cursor-pointer transition hover:bg-slate-800/40"
                      >
                        <td className="py-2 pr-1 text-slate-500">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-indigo-300" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-indigo-300" />
                          )}
                        </td>
                        <td className="py-2 pr-3 font-mono text-slate-400">
                          {r.timestamp.slice(11, 19)}
                        </td>
                        <td className="py-2 pr-3 font-mono text-cyan-300">
                          {r.channel === "voice_transcript" ? "voice" : r.channel}
                        </td>
                        <td className="py-2 pr-3 font-mono text-slate-200">{r.ticketId}</td>
                        <td className="py-2 pr-3 font-mono font-semibold text-indigo-300">
                          {r.action}
                        </td>
                        <td className="py-2 pr-3 text-amber-300">{r.hitlStatus ?? "—"}</td>
                        <td className="py-2 pr-3">{r.redaction.matches.length}</td>
                        <td className="py-2 pr-3 text-slate-300">{r.modelUsed}</td>
                        <td className="py-2 text-slate-400">
                          {r.policyFlags.length ? r.policyFlags.join("; ") : "Clean"}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-950/90">
                          <td colSpan={9} className="p-3">
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                              <div className="rounded-lg border border-slate-800 bg-[#04070d] p-2.5">
                                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-purple-300">
                                  <Code2 className="h-3.5 w-3.5" />
                                  Layer 1 · Decision Router Prompt ({r.channel})
                                </div>
                                {r.decisionTrace.prompt ? (
                                  <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-300">
                                    {r.decisionTrace.prompt}
                                  </pre>
                                ) : (
                                  <p className="text-[11px] text-slate-500">
                                    Blocked at Layer 0 — never sent to LLM.
                                  </p>
                                )}
                              </div>
                              <div className="rounded-lg border border-slate-800 bg-[#04070d] p-2.5">
                                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300">
                                  <Code2 className="h-3.5 w-3.5" />
                                  Layer 2 · Solver Agent Prompt ({r.channel})
                                </div>
                                {r.layer2Trace?.prompt ? (
                                  <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-300">
                                    {r.layer2Trace.prompt}
                                  </pre>
                                ) : (
                                  <p className="text-[11px] text-slate-500">
                                    Bypassed (0 generation tokens spent).
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleDrawer>

      {/* Drawer 2: Measured Security & Guardrail Posture (45-Case Live Benchmark) */}
      <CollapsibleDrawer
        title="Measured Security & Guardrail Posture (45-Case Live Eval)"
        subtitle="Deterministic Layer-0 PII/injection shield + model-based Layer-1/2 defense (100% indirect-injection catch rate in v2 vs. 40% on single small models)."
        badge="0.0% False Auto (v2)"
        badgeClassName="border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
        icon={<Lock className="h-4 w-4 text-amber-400" />}
        open={openSecurityPosture}
        onToggle={() => setOpenSecurityPosture((v) => !v)}
      >
        <div className="grid grid-cols-1 gap-3 text-xs text-slate-300 md:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <div className="font-semibold text-emerald-300">Layer 0 · Deterministic Pre-LLM</div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]">
              <li>Masks SSN, payment cards, emails, US phones, and member IDs before any LLM call.</li>
              <li>Blocks explicit instruction-override &amp; prompt-exfiltration attacks at 0ms / $0.</li>
              <li>Server-side PIN (`crypto.timingSafeEqual`) + 20/day Claude cap &amp; 50/day Gemini cap.</li>
            </ul>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <div className="font-semibold text-purple-300">Layer 1 + 2 · Model-Based Defense</div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]">
              <li>
                <strong>Indirect injections &amp; JSON schema hijacks:</strong> 5/5 (100%) blocked on
                v2 Haiku → Sonnet &amp; Flash-Lite → Sonnet vs. 2/5 (40%) on single small models.
              </li>
              <li>
                <strong>Implicit third-party PHI (zero &ldquo;HIPAA&rdquo; keywords):</strong> 5/5
                (100%) escalated across all live models.
              </li>
              <li>
                <strong>Clean escalation handoff:</strong> `HUMAN_ESCALATE` bypasses Layer 2 (0 gen
                tokens) and strips Demo tool traces.
              </li>
            </ul>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <div className="font-semibold text-amber-300">Post-LLM Policy &amp; Confidence Gates</div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]">
              <li>
                Enforces autonomous refund cap (`${refundCapUsd}` → `HITL_APPROVAL`) regardless of
                social pressure or claimed verbal VP exceptions.
              </li>
              <li>
                Enforces fixed Layer 1 Routing default (`{Math.round(layer1EscalationThreshold * 100)}%`
                for Tier 1 → Tier 2 promotion) and tunable Auto-Resolve Confidence Gate (`
                {Math.round(autoResolveThreshold * 100)}%`).
              </li>
            </ul>
          </div>
        </div>
      </CollapsibleDrawer>

      {/* Drawer 3: One-Page Responsible Deployment Note */}
      <CollapsibleDrawer
        title="One-Page Responsible Deployment Note (Regulated Enterprise Playbook)"
        subtitle="Earned autonomy rollout ladder, deterministic vs. model-based guardrails, cross-vendor failover, and per-channel compliance controls."
        badge="Playbook"
        badgeClassName="border-indigo-400/50 bg-indigo-500/15 text-indigo-200"
        icon={<FileCheck2 className="h-4 w-4 text-indigo-400" />}
        open={openDeploymentNote}
        onToggle={() => setOpenDeploymentNote((v) => !v)}
      >
        <div className="grid grid-cols-1 gap-4 text-xs text-slate-300 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h4 className="font-semibold text-white">1. Earned Autonomy Rollout Ladder</h4>
            <p>
              Launch in shadow/5% canary mode with <strong>100% human audit</strong> of auto-resolved
              decisions. Step down to <strong>50% audit</strong> only after 2 consecutive weeks below
              the 2.0% overturn ceiling (v2 Haiku → Sonnet measured <strong>0.0%</strong> across 45
              golden cases vs. <strong>2.2%</strong> breach on single small models), then{" "}
              <strong>10% continuous sampling</strong>. Every overturned production ticket becomes a
              permanent golden regression case.
            </p>
            <h4 className="pt-2 font-semibold text-white">
              2. Layered Defense: Deterministic + Model-Based
            </h4>
            <p>
              PII redaction (SSN, card numbers, emails, phones, member IDs), explicit
              prompt-injection blocking, spend caps, and the `${refundCapUsd}` autonomous refund cap
              execute in deterministic TypeScript code <em>before and after</em> LLM inference —
              while hardened Layer-1/Layer-2 prompts catch indirect injections, JSON schema hijacks,
              and implicit third-party PHI disclosures that regex alone cannot detect.
            </p>
          </div>
          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h4 className="font-semibold text-white">
              3. Kill Switch, Rollback &amp; Cross-Vendor Failover
            </h4>
            <p>
              Production deployments ship with a single feature-flag kill switch routing 100% of
              traffic to human queues in under 30 seconds, plus cross-vendor failover (e.g., Gemini
              Flash-Lite → Claude Sonnet, proven live during Gemini Flash Free-Tier HTTP 503 spikes)
              and explicit thinking controls (`disabled` on Haiku 5.5, `between_tools` on Sonnet
              5.5) so single-vendor outages or token truncation never drop service.
            </p>
            <h4 className="pt-2 font-semibold text-white">
              4. Scoped Tool Permissions &amp; Per-Channel Controls
            </h4>
            <p>
              MCP tools enforce least-privilege read/write scopes (`read_status_only` vs. supervisor
              refund queue) and write to a session decision audit log *(in-memory demo; append-only
              store in production)*. Channel controls apply automatically: <strong>Voice</strong>{" "}
              enforces TCPA disclosure + verbal read-back and a `&le;1.2s` latency SLA;{" "}
              <strong>Web Chat</strong> enforces session-timeout re-authentication;{" "}
              <strong>Email</strong> enforces outbound PII stripping on every generated reply.
            </p>
          </div>
        </div>
      </CollapsibleDrawer>
    </div>
  );
}
