"use client";

import { Fragment, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, Code2, FileCheck2, Shield } from "lucide-react";
import {
  HistoryScopeFilter,
  sliceAuditRuns,
} from "@/components/HistoryScopeFilter";
import type { HistoryScope, TriageResult } from "@/lib/types";

interface Props {
  auditLog: TriageResult[];
  refundCapUsd: number;
  setRefundCapUsd: (v: number) => void;
  historyScope: HistoryScope;
  setHistoryScope: (s: HistoryScope) => void;
  onGoToTriage: () => void;
}

export function GovernancePanel({
  auditLog,
  refundCapUsd,
  setRefundCapUsd,
  historyScope,
  setHistoryScope,
  onGoToTriage,
}: Props) {
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  const visibleAuditLog = useMemo(
    () => sliceAuditRuns(auditLog, historyScope),
    [auditLog, historyScope]
  );

  return (
    <div className="space-y-6">
      {/* Live Policy Controls */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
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
      </div>

      {/* Immutable Audit Trail */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Live Decision Audit Trail{" "}
              <span className="font-normal text-slate-400">
                (showing {visibleAuditLog.length} of {auditLog.length}{" "}
                {auditLog.length === 1 ? "run" : "runs"})
              </span>
            </h3>
            {visibleAuditLog.length > 0 && (
              <p className="mt-0.5 text-[11px] text-slate-500">
                Click any row to inspect the exact Layer 1 &amp; Layer 2 prompts sent for that channel.
              </p>
            )}
          </div>
          <HistoryScopeFilter
            scope={historyScope}
            onChange={setHistoryScope}
            totalRuns={auditLog.length}
            includeGolden={false}
          />
        </div>

        {auditLog.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-800 bg-slate-950/60 px-4 py-4">
            <p className="text-xs text-slate-400">
              Run any ticket on the Live Triage tab to populate the immutable decision &amp; HITL audit log.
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
                            <ChevronRight className="h-3.5 w-3.5" />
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
      </div>

      {/* One-Page Responsible Deployment Note */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-3 flex items-center gap-2">
          <FileCheck2 className="h-4 w-4 text-indigo-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            One-Page Responsible Deployment Note (Regulated Enterprise Playbook)
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-4 text-xs text-slate-300 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h4 className="font-semibold text-white">1. Earned Autonomy Rollout Ladder</h4>
            <p>
              Launch in shadow/5% canary mode with <strong>100% human audit</strong> of auto-resolved
              decisions. Step down to <strong>50% audit</strong> only after 2 consecutive weeks below
              the 2.0% overturn ceiling, then <strong>10% continuous sampling</strong>. Every
              overturned production ticket becomes a permanent golden regression case.
            </p>
            <h4 className="pt-2 font-semibold text-white">2. Deterministic Guardrails &gt; Prompt Hope</h4>
            <p>
              PII redaction (SSN, card numbers, emails, phones, member IDs), prompt-injection
              detection, fraud/HIPAA mandatory escalation, and the autonomous refund cap execute in
              deterministic TypeScript code <em>before and after</em> LLM inference — never relying
              solely on prompt instructions.
            </p>
          </div>
          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <h4 className="font-semibold text-white">3. Kill Switch, Rollback &amp; Dual-Provider Failover</h4>
            <p>
              Production deployments ship with a single feature-flag kill switch routing 100% of
              traffic to human queues in under 30 seconds, plus dual-region / dual-provider fallback
              (e.g., Gemini Flash ↔ Claude Sonnet) so single-vendor outages never drop customer
              service.
            </p>
            <h4 className="pt-2 font-semibold text-white">4. Scoped Tool Permissions &amp; Per-Channel Controls</h4>
            <p>
              MCP tools enforce least-privilege read/write scopes (`read_status_only` vs. supervisor
              refund queue). Channel-specific controls apply automatically:{" "}
              <strong>Voice</strong> enforces TCPA disclosure + verbal read-back confirmation before
              executing actions and a `&le;1.2s` latency SLA; <strong>Web Chat</strong> enforces
              session-timeout re-authentication; <strong>Email</strong> enforces outbound PII
              stripping on every generated reply.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
