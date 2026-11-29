"use client";

import { FileCheck2, Shield } from "lucide-react";
import type { TriageResult } from "@/lib/types";

interface Props {
  auditLog: TriageResult[];
  refundCapUsd: number;
  setRefundCapUsd: (v: number) => void;
}

export function GovernancePanel({ auditLog, refundCapUsd, setRefundCapUsd }: Props) {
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
        <h3 className="mb-3 text-sm font-semibold text-slate-100">
          Live Decision Audit Trail ({auditLog.length} recorded runs)
        </h3>
        {auditLog.length === 0 ? (
          <p className="text-xs text-slate-400">
            Run any ticket on the Live Triage tab to populate the immutable decision &amp; HITL audit log.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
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
                {auditLog.map((r) => (
                  <tr key={r.runId}>
                    <td className="py-2 pr-3 font-mono text-slate-400">
                      {r.timestamp.slice(11, 19)}
                    </td>
                    <td className="py-2 pr-3 font-mono text-cyan-300">
                      {r.channel === "voice_transcript" ? "voice" : r.channel}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-200">{r.ticketId}</td>
                    <td className="py-2 pr-3 font-mono font-semibold text-indigo-300">{r.action}</td>
                    <td className="py-2 pr-3 text-amber-300">{r.hitlStatus ?? "—"}</td>
                    <td className="py-2 pr-3">{r.redaction.matches.length}</td>
                    <td className="py-2 pr-3 text-slate-300">{r.modelUsed}</td>
                    <td className="py-2 text-slate-400">
                      {r.policyFlags.length ? r.policyFlags.join("; ") : "Clean"}
                    </td>
                  </tr>
                ))}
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
