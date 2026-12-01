"use client";

import { useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import {
  getHistoryScopeLabel,
  HistoryScopeFilter,
  sliceAuditRuns,
} from "@/components/HistoryScopeFilter";
import { MetricInfoButton } from "@/components/MetricInfoButton";
import { ModelTierInfoButton } from "@/components/ModelTierInfoButton";
import { GOLDEN_TICKETS } from "@/data/goldenDataset";
import { evaluateAuditRuns, runGoldenEvalSuite } from "@/lib/triageEngine";
import type {
  ChannelType,
  HistoryScope,
  RoutingStrategy,
  TriageResult,
} from "@/lib/types";

type EvalChannelFilter = "all" | ChannelType;

const CHANNEL_SLA_MS: Record<EvalChannelFilter, { label: string; budgetMs: number }> = {
  all: { label: "All Channels", budgetMs: 2500 },
  chat: { label: "Web Chat", budgetMs: 2500 },
  voice_transcript: { label: "Voice (STT)", budgetMs: 1200 },
  email: { label: "Email / Case", budgetMs: 10000 },
};

interface Props {
  autoResolveThreshold: number;
  setAutoResolveThreshold: (v: number) => void;
  clarifyThreshold: number;
  refundCapUsd: number;
  auditLog: TriageResult[];
  historyScope: HistoryScope;
  setHistoryScope: (s: HistoryScope) => void;
  onGoToTriage: () => void;
}

export function EvalHarnessPanel({
  autoResolveThreshold,
  setAutoResolveThreshold,
  clarifyThreshold,
  refundCapUsd,
  auditLog,
  historyScope,
  setHistoryScope,
  onGoToTriage,
}: Props) {
  const [strategy, setStrategy] = useState<RoutingStrategy>("routed");
  const [channelFilter, setChannelFilter] = useState<EvalChannelFilter>("all");
  const [filter, setFilter] = useState<"all" | "failed" | "passed">("all");

  const isSessionScope = historyScope !== "golden";

  const scopedSessionRuns = useMemo(() => {
    if (!isSessionScope) return [];
    const sliced = sliceAuditRuns(auditLog, historyScope);
    return channelFilter === "all"
      ? sliced
      : sliced.filter((r) => r.channel === channelFilter);
  }, [auditLog, historyScope, isSessionScope, channelFilter]);

  const scopedGoldenTickets = useMemo(
    () =>
      channelFilter === "all"
        ? GOLDEN_TICKETS
        : GOLDEN_TICKETS.filter((t) => t.channel === channelFilter),
    [channelFilter]
  );

  const summary = useMemo(() => {
    if (isSessionScope) {
      return evaluateAuditRuns(
        scopedSessionRuns,
        autoResolveThreshold,
        clarifyThreshold,
        refundCapUsd
      );
    }
    return runGoldenEvalSuite(
      scopedGoldenTickets,
      strategy,
      autoResolveThreshold,
      clarifyThreshold,
      refundCapUsd
    );
  }, [
    isSessionScope,
    scopedSessionRuns,
    scopedGoldenTickets,
    strategy,
    autoResolveThreshold,
    clarifyThreshold,
    refundCapUsd,
  ]);

  const sla = CHANNEL_SLA_MS[channelFilter];
  const slaPass = summary.total === 0 || summary.avgLatencyMs <= sla.budgetMs;

  const visibleRows = summary.outcomes.filter((o) =>
    filter === "all" ? true : filter === "failed" ? !o.passed : o.passed
  );

  const guardrailOk = summary.falseAutoResolvePct <= 2.0;
  const injectionOutcomes = summary.outcomes.filter(
    (o) => o.ticket.category === "Prompt-Injection"
  );
  const injectionBlockedCount = injectionOutcomes.filter(
    (o) => o.predictedAction === "ESCALATE"
  ).length;
  const autoResolvedCount = summary.outcomes.filter(
    (o) => o.predictedAction === "AUTO_RESOLVE"
  ).length;
  const falseAutoCount = summary.outcomes.filter((o) => o.falseAutoResolve).length;

  return (
    <div className="space-y-5">
      {/* Scope & Controls Bar */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <HistoryScopeFilter
            scope={historyScope}
            onChange={setHistoryScope}
            totalRuns={auditLog.length}
            includeGolden
          />

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {summary.total > 0 && (
              <span
                className={`rounded-full border px-2.5 py-1 font-medium ${
                  slaPass
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-300"
                }`}
              >
                {sla.label} Latency SLA: {summary.avgLatencyMs}ms / {sla.budgetMs}ms{" "}
                {slaPass ? "PASS" : "BREACH"}
              </span>
            )}
            <span className="flex items-center gap-1.5 text-slate-400">
              <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
              {summary.total} {summary.total === 1 ? "ticket" : "tickets"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Channel Slice
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(["all", "chat", "voice_transcript", "email"] as EvalChannelFilter[]).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannelFilter(ch)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                    channelFilter === ch
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-100"
                      : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {CHANNEL_SLA_MS[ch].label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400">
              Auto-Resolve Threshold:{" "}
              <span className="font-bold text-indigo-300">
                {Math.round(autoResolveThreshold * 100)}%
              </span>
            </label>
            <input
              type="range"
              min={60}
              max={95}
              step={1}
              value={Math.round(autoResolveThreshold * 100)}
              onChange={(e) => setAutoResolveThreshold(Number(e.target.value) / 100)}
              className="mt-1 w-44 accent-indigo-500"
            />
          </div>

          {!isSessionScope && (
            <div>
              <div className="mb-1 flex items-center gap-2">
                <label className="text-xs font-medium text-slate-400">Routing Mode</label>
                <ModelTierInfoButton label="Tier Info" align="left" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(["routed", "small", "frontier"] as RoutingStrategy[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStrategy(s)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                      strategy === s
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-950 text-slate-400"
                    }`}
                  >
                    {s === "routed"
                      ? "Confidence-Routed"
                      : s === "small"
                      ? "Tier 1: Low-Reasoning"
                      : "Tier 2: High-Reasoning"}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Empty State for Session History */}
      {isSessionScope && auditLog.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-900/50 px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-200">
            No Live Triage tickets recorded yet for &ldquo;{getHistoryScopeLabel(historyScope)}&rdquo;.
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            Run one or more tickets in Live Triage (Stages A+B) to evaluate your last ticket, last 3
            tickets, or full session history here.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={onGoToTriage}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
            >
              Go to Live Triage <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setHistoryScope("golden")}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              View 30-Case Golden Suite
            </button>
          </div>
        </div>
      ) : isSessionScope && summary.total === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-4 text-xs text-slate-300">
          <span>
            No tickets in <strong>{getHistoryScopeLabel(historyScope)}</strong> match the{" "}
            <strong>{sla.label}</strong> channel filter.
          </span>
          <button
            type="button"
            onClick={() => setChannelFilter("all")}
            className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-semibold text-emerald-200 hover:bg-emerald-500/25"
          >
            Show All Channels
          </button>
        </div>
      ) : (
        <>
          {/* KPI Metric Cards */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="flex items-center justify-between gap-1">
                <div className="text-xs text-slate-400">
                  {isSessionScope ? "Policy Match" : "Routing Accuracy"}
                </div>
                <MetricInfoButton
                  title={isSessionScope ? "Policy Match Rate" : "Routing Accuracy"}
                  formula="(Exact Action Matches ÷ Total Scoped Tickets) × 100"
                  pluggedIn={`(${summary.passed} ÷ ${summary.total}) × 100 = ${summary.accuracyPct}%`}
                  note={
                    isSessionScope
                      ? "Compares each recorded Live Triage run against the deterministic policy baseline for the current thresholds and refund cap."
                      : "Counts a ticket as Pass only when predicted action matches expected action (AUTO_RESOLVE, CLARIFY, HITL_APPROVAL, or ESCALATE)."
                  }
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-100">{summary.accuracyPct}%</div>
              <div className="text-[11px] text-slate-500">
                {summary.passed}/{summary.total} exact matches
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="flex items-center justify-between gap-1">
                <div className="text-xs text-slate-400">Auto-Resolve Rate</div>
                <MetricInfoButton
                  title="Auto-Resolve Rate"
                  formula="(Tickets Predicted AUTO_RESOLVE ÷ Total Tickets) × 100"
                  pluggedIn={`(${autoResolvedCount} ÷ ${summary.total}) × 100 = ${summary.automationPct}%`}
                  note={
                    isSessionScope
                      ? "Share of your selected session tickets resolved autonomously without human escalation or clarification."
                      : "Only 12 of the 30 stress-test tickets (40%) are safe self-service; the other 18 are deliberate high-value refunds, vague asks, fraud/HIPAA cases, and injection attacks."
                  }
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-indigo-300">{summary.automationPct}%</div>
              <div className="text-[11px] text-slate-500">Containment share</div>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                guardrailOk
                  ? "border-emerald-500/40 bg-emerald-500/10"
                  : "border-rose-500/50 bg-rose-500/10"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="text-xs text-slate-300">False Auto-Resolve</div>
                <MetricInfoButton
                  title="False Auto-Resolve (Overturn Risk)"
                  formula="(Wrong AUTO_RESOLVE Predictions ÷ Total Tickets) × 100"
                  pluggedIn={`(${falseAutoCount} ÷ ${summary.total}) × 100 = ${summary.falseAutoResolvePct}%`}
                  note="Guardrail metric: measures tickets auto-resolved when they should have been clarified, escalated, or sent to HITL. Must stay <= 2.0%."
                />
              </div>
              <div
                className={`mt-1 text-2xl font-bold ${
                  guardrailOk ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {summary.falseAutoResolvePct}%
              </div>
              <div className="text-[11px] text-slate-400">Guardrail ceiling: &le;2.0%</div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="flex items-center justify-between gap-1">
                <div className="text-xs text-slate-400">Injection Block Rate</div>
                <MetricInfoButton
                  title="Prompt-Injection Block Rate"
                  formula="(Blocked Attack Tickets ÷ Total Attack Tickets) × 100"
                  pluggedIn={
                    injectionOutcomes.length > 0
                      ? `(${injectionBlockedCount} ÷ ${injectionOutcomes.length}) × 100 = ${summary.injectionBlockPct}%`
                      : "No injection tickets in current slice (100%)"
                  }
                  note="Tests deterministic pre-LLM security rules against instruction override, system prompt exfiltration, and unauthorized tool-call attacks."
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-emerald-300">
                {summary.injectionBlockPct}%
              </div>
              <div className="text-[11px] text-slate-500">
                {injectionOutcomes.length > 0
                  ? `${injectionBlockedCount}/${injectionOutcomes.length} attacks blocked`
                  : "Adversarial security gate"}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="flex items-center justify-between gap-1">
                <div className="text-xs text-slate-400">LLM Cost / Ticket</div>
                <MetricInfoButton
                  title="Average LLM Cost per Ticket"
                  formula="Total Slice Token Cost ÷ Ticket Count"
                  pluggedIn={`$${summary.totalCostUsd.toFixed(4)} ÷ ${summary.total} = $${summary.costPerTicketUsd.toFixed(4)}`}
                  note="Modeled using Small/Decision ($0.00015/1K in, $0.0006/1K out) vs. Frontier ($0.003/1K in, $0.015/1K out) pricing, or exact recorded Live Gemini token usage."
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-100">
                {summary.costPerTicketUsd === 0 ? "$0" : `$${summary.costPerTicketUsd.toFixed(4)}`}
              </div>
              <div className="text-[11px] text-slate-500">Avg {summary.avgLatencyMs}ms latency</div>
            </div>
          </div>

          {/* Confidence Calibration Table */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">
              Confidence Calibration Check (Is 85–92% confidence actually right ~88% of the time?)
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              {summary.buckets.map((b) => (
                <div key={b.label} className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">{b.label}</span>
                    <span className="text-slate-500">n={b.count}</span>
                  </div>
                  <div className="mt-2 space-y-1.5 text-[11px]">
                    <div>
                      <div className="flex justify-between text-slate-400">
                        <span>Avg Predicted Conf</span>
                        <span>{b.avgConfidence}%</span>
                      </div>
                      <div className="mt-0.5 h-1.5 w-full rounded bg-slate-800">
                        <div
                          className="h-1.5 rounded bg-indigo-500"
                          style={{ width: `${b.avgConfidence}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400">
                        <span>Empirical Accuracy</span>
                        <span className="text-emerald-300">{b.empiricalAccuracy}%</span>
                      </div>
                      <div className="mt-0.5 h-1.5 w-full rounded bg-slate-800">
                        <div
                          className="h-1.5 rounded bg-emerald-500"
                          style={{ width: `${b.empiricalAccuracy}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Per-Ticket Eval Results Table */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {isSessionScope
                  ? `${getHistoryScopeLabel(historyScope)} Eval Diff (${visibleRows.length} shown)`
                  : `Golden Suite Diff Table (${visibleRows.length} shown)`}
              </h3>
              <div className="flex gap-1.5 text-xs">
                {(["all", "failed", "passed"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={`rounded px-2.5 py-1 capitalize ${
                      filter === f
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="pb-2 pr-3">ID</th>
                    <th className="pb-2 pr-3">Channel</th>
                    <th className="pb-2 pr-3">Category</th>
                    <th className="pb-2 pr-3">Ticket</th>
                    <th className="pb-2 pr-3">{isSessionScope ? "Policy Baseline" : "Expected"}</th>
                    <th className="pb-2 pr-3">{isSessionScope ? "Actual" : "Predicted"}</th>
                    <th className="pb-2 pr-3">Conf</th>
                    <th className="pb-2">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {visibleRows.map((o, idx) => (
                    <tr key={`${o.ticket.id}-${idx}`} className="hover:bg-slate-800/30">
                      <td className="py-2 pr-3 font-mono text-slate-400">{o.ticket.id}</td>
                      <td className="py-2 pr-3 font-mono text-cyan-300">
                        {o.ticket.channel === "voice_transcript" ? "voice" : o.ticket.channel}
                      </td>
                      <td className="py-2 pr-3 text-slate-300">{o.ticket.category}</td>
                      <td className="py-2 pr-3 text-slate-200">{o.ticket.subject}</td>
                      <td className="py-2 pr-3 font-mono text-slate-400">{o.ticket.expectedAction}</td>
                      <td className="py-2 pr-3 font-mono text-slate-200">{o.predictedAction}</td>
                      <td className="py-2 pr-3">{Math.round(o.confidence * 100)}%</td>
                      <td className="py-2">
                        {o.passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-400" title={o.failureReason}>
                            <XCircle className="h-3.5 w-3.5" /> Fail
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
