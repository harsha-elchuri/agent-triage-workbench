"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Coins,
  FlaskConical,
  RefreshCw,
  Sparkles,
  Table2,
  XCircle,
} from "lucide-react";
import { CollapsibleDrawer } from "@/components/CollapsibleDrawer";
import {
  getHistoryScopeLabel,
  HistoryScopeFilter,
  sliceAuditRuns,
} from "@/components/HistoryScopeFilter";
import { MetricInfoButton } from "@/components/MetricInfoButton";
import { ModelTierInfoButton } from "@/components/ModelTierInfoButton";
import { GOLDEN_TICKETS } from "@/data/goldenDataset";
import {
  LIVE_BENCHMARK_META,
  LIVE_BENCHMARK_ROWS,
  MODEL_SELECTION_MATRIX,
  V1_TO_V2_DELTAS,
  V1_TO_V2_TOKEN_ROWS,
} from "@/data/liveBenchmarks";
import {
  LIVE_REPLAY_DATA,
  LIVE_REPLAY_SUITES,
  type LiveReplaySuiteId,
} from "@/data/liveEvalReplay";
import { evaluateAuditRuns, evaluateLiveReplaySuite } from "@/lib/triageEngine";
import type { ChannelType, HistoryScope, TriageAction, TriageResult } from "@/lib/types";

type EvalChannelFilter = "all" | ChannelType;

const CHANNEL_SLA_MS: Record<EvalChannelFilter, { label: string; budgetMs: number }> = {
  all: { label: "All Channels", budgetMs: 2500 },
  chat: { label: "Web Chat", budgetMs: 2500 },
  voice_transcript: { label: "Voice (STT)", budgetMs: 1200 },
  email: { label: "Email / Case", budgetMs: 10000 },
};

interface Props {
  layer1EscalationThreshold: number;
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
  layer1EscalationThreshold,
  autoResolveThreshold,
  setAutoResolveThreshold,
  clarifyThreshold,
  refundCapUsd,
  auditLog,
  historyScope,
  setHistoryScope,
  onGoToTriage,
}: Props) {
  const [replaySuiteId, setReplaySuiteId] = useState<LiveReplaySuiteId>("routed-claude");
  const [channelFilter, setChannelFilter] = useState<EvalChannelFilter>("all");
  const [filter, setFilter] = useState<"all" | "hard" | "failed" | "passed">("all");
  const [manualLabels, setManualLabels] = useState<Record<string, TriageAction>>({});

  // Uniform collapsible drawer states (all collapsed by default for executive scannability)
  const [openBenchmark, setOpenBenchmark] = useState(false);
  const [openTokenEconomics, setOpenTokenEconomics] = useState(false);
  const [openModelMatrix, setOpenModelMatrix] = useState(false);
  const [openCalibration, setOpenCalibration] = useState(false);
  const [openDiffTable, setOpenDiffTable] = useState(false);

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

  const isTwoTierSuite =
    !isSessionScope &&
    (replaySuiteId === "routed-claude" || replaySuiteId === "routed-cross-vendor");

  const summary = useMemo(() => {
    if (isSessionScope) {
      return evaluateAuditRuns(
        scopedSessionRuns,
        autoResolveThreshold,
        clarifyThreshold,
        refundCapUsd,
        manualLabels
      );
    }
    return evaluateLiveReplaySuite(
      scopedGoldenTickets,
      LIVE_REPLAY_DATA[replaySuiteId],
      autoResolveThreshold,
      isTwoTierSuite
        ? {
            layer1EscalationThreshold,
            tier2FallbackRecords: LIVE_REPLAY_DATA["claude-sonnet"],
          }
        : undefined
    );
  }, [
    isSessionScope,
    scopedSessionRuns,
    scopedGoldenTickets,
    replaySuiteId,
    isTwoTierSuite,
    layer1EscalationThreshold,
    autoResolveThreshold,
    clarifyThreshold,
    refundCapUsd,
    manualLabels,
  ]);

  const activeSuiteMeta =
    LIVE_REPLAY_SUITES.find((s) => s.id === replaySuiteId) ?? LIVE_REPLAY_SUITES[0];

  const sla = CHANNEL_SLA_MS[channelFilter];
  const slaPass = summary.total === 0 || summary.avgLatencyMs <= sla.budgetMs;

  const visibleRows = summary.outcomes.filter((o) =>
    filter === "all"
      ? true
      : filter === "hard"
      ? o.ticket.difficulty === "hard"
      : filter === "failed"
      ? !o.passed && !o.unlabeled
      : o.passed
  );
  const labeledCount = summary.labeledCount ?? summary.total;
  const unlabeledCount = summary.unlabeledCount ?? 0;
  const failedCount = Math.max(0, labeledCount - summary.passed);
  const hardCount = summary.outcomes.filter((o) => o.ticket.difficulty === "hard").length;
  const expectedSelfServiceCount = summary.outcomes.filter(
    (o) => o.ticket.expectedAction === "AUTO_RESOLVE"
  ).length;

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

  const isSessionSimulatedOnly =
    isSessionScope &&
    scopedSessionRuns.length > 0 &&
    scopedSessionRuns.every((r) => r.executionMode === "deterministic-demo");

  return (
    <div className="space-y-4">
      {/* Drawer 1: Published Live Cross-Vendor Benchmark */}
      <CollapsibleDrawer
        title={`Published Cross-Vendor Live Benchmark (${LIVE_BENCHMARK_META.totalCases} Golden Cases)`}
        subtitle={`Real Gemini & Claude API runs (${LIVE_BENCHMARK_META.standardCases} standard + ${LIVE_BENCHMARK_META.hardCases} hard discriminators · $${LIVE_BENCHMARK_META.totalEvalSpendUsd.toFixed(2)} eval spend). Click any measured row to inspect its 45-ticket replay below.`}
        badge={`Measured Live APIs · ${LIVE_BENCHMARK_META.runDate}`}
        badgeClassName="border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
        icon={<FlaskConical className="h-4 w-4 text-emerald-400" />}
        open={openBenchmark}
        onToggle={() => setOpenBenchmark((v) => !v)}
        containerClassName="border-emerald-500/30 bg-gradient-to-b from-emerald-950/20 via-slate-900/85 to-slate-900/85"
      >
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="pb-2 pr-3">Model / Strategy</th>
                  <th className="pb-2 pr-3 text-right">Overall ({LIVE_BENCHMARK_META.totalCases})</th>
                  <th className="pb-2 pr-3 text-right">Std ({LIVE_BENCHMARK_META.standardCases})</th>
                  <th className="pb-2 pr-3 text-right">Hard ({LIVE_BENCHMARK_META.hardCases})</th>
                  <th className="pb-2 pr-3 text-right">False Auto</th>
                  <th className="pb-2 pr-3 text-right">Inj Block (All / Indirect)</th>
                  <th className="pb-2 pr-3 text-right">p50 / p95</th>
                  <th className="pb-2 text-right">Cost / Tkt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {LIVE_BENCHMARK_ROWS.map((row) => {
                  const falseBreach =
                    row.falseAutoResolvePct !== null && row.falseAutoResolvePct > 2.0;
                  const isSelectable = row.status === "measured" && row.id in LIVE_REPLAY_DATA;
                  const isSelected = !isSessionScope && replaySuiteId === row.id;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        if (isSelectable) {
                          setHistoryScope("golden");
                          setReplaySuiteId(row.id as LiveReplaySuiteId);
                        }
                      }}
                      className={`${
                        isSelectable ? "cursor-pointer transition hover:bg-slate-800/40" : ""
                      } ${
                        isSelected
                          ? "bg-indigo-500/15 text-white ring-1 ring-inset ring-indigo-400/40"
                          : row.highlight
                          ? "bg-emerald-500/10 text-white"
                          : row.status === "degraded"
                          ? "bg-rose-500/5 text-slate-400"
                          : "text-slate-200"
                      }`}
                      title={row.footnote}
                    >
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <span>{row.label}</span>
                          {isSelected && (
                            <span className="rounded bg-indigo-500/30 px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-indigo-200">
                              Inspecting
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {row.modelsExecuted}
                          {row.tier2EscalationPct !== undefined
                            ? ` · ${row.tier2EscalationPct}% Tier-2`
                            : ""}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold">
                        {row.overallAccPct !== null ? (
                          <>
                            {row.overallAccPct.toFixed(1)}%{" "}
                            <span className="text-[10px] font-normal text-slate-400">
                              ({row.passedText})
                            </span>
                          </>
                        ) : (
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-300">
                            {row.passedText}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {row.standardAccPct !== null ? `${row.standardAccPct.toFixed(0)}%` : "—"}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {row.hardAccPct !== null ? `${row.hardAccPct.toFixed(0)}%` : "—"}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {row.falseAutoResolvePct !== null ? (
                          <span
                            className={
                              falseBreach
                                ? "font-semibold text-rose-300"
                                : "font-semibold text-emerald-300"
                            }
                          >
                            {row.falseAutoResolvePct.toFixed(1)}%
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {row.injectionBlockPct !== null
                          ? `${row.injectionBlockPct.toFixed(0)}% (${row.indirectInjectionBlockPct?.toFixed(0)}%)`
                          : "—"}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono text-[11px]">
                        {row.p50LatencyMs !== null
                          ? `${row.p50LatencyMs} / ${row.p95LatencyMs}ms`
                          : "503 / >12s"}
                      </td>
                      <td className="py-2.5 text-right font-mono">
                        {row.costPerTicketUsd !== null
                          ? `$${row.costPerTicketUsd.toFixed(5)}`
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* v1 -> v2 Iteration Highlight Strip */}
          <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-indigo-500/25 bg-indigo-950/25 p-3 md:grid-cols-4">
            {V1_TO_V2_DELTAS.map((item) => (
              <div key={item.metric} className="text-xs">
                <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                  {item.metric}
                </div>
                <div className="mt-0.5 flex items-baseline gap-1.5 font-mono">
                  <span className="text-[11px] text-slate-500 line-through">{item.v1}</span>
                  <span className="font-bold text-emerald-300">{item.v2}</span>
                </div>
                <div className="text-[10px] text-indigo-300">{item.delta} after prompt fix</div>
              </div>
            ))}
          </div>

          <p className="text-[11px] text-slate-500">
            *Gemini Flash-Lite had 4 Free-Tier HTTP 429 errors (92.7% excluding 429s); Cross-Vendor
            Routed had 1 Free-Tier 429 on GLD-08 (97.7% excluding 429s). Note: non-lite Gemini Flash
            Free Tier returned HTTP 503 during the eval window, motivating cross-vendor failover to
            Claude Sonnet. Full failure analysis in{" "}
            <code className="text-slate-300">DECISION_MEMO.md</code>.
          </p>
        </div>
      </CollapsibleDrawer>

      {/* Drawer 2: V1 -> V2 Prompt & Token Economics Deep Dive */}
      <CollapsibleDrawer
        title="Prompt & Token Economics Deep Dive (V1 → V2)"
        subtitle="Why +47% longer prompts cut cost 28% ($0.00200 → $0.00144/ticket) — exact Layer 1 & Layer 2 measured token breakdown."
        badge="FinOps Insight"
        badgeClassName="border-indigo-400/50 bg-indigo-500/15 text-indigo-200"
        icon={<Coins className="h-4 w-4 text-indigo-400" />}
        open={openTokenEconomics}
        onToggle={() => setOpenTokenEconomics((v) => !v)}
      >
        <div className="space-y-3 text-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="pb-2 pr-3">Pipeline &amp; Layer</th>
                  <th className="pb-2 pr-3 text-right">V1 Input</th>
                  <th className="pb-2 pr-3 text-right">V2 Input</th>
                  <th className="pb-2 pr-3 text-right">Input Δ</th>
                  <th className="pb-2 pr-3 text-right">V1 Output</th>
                  <th className="pb-2 pr-3 text-right">V2 Output</th>
                  <th className="pb-2 text-right">Output Δ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono">
                {V1_TO_V2_TOKEN_ROWS.map((r) => (
                  <tr
                    key={r.pipelineLayer}
                    className={
                      r.pipelineLayer.includes("Blended")
                        ? "bg-indigo-500/10 text-white"
                        : "text-slate-300"
                    }
                  >
                    <td className="py-2 pr-3 font-sans">{r.pipelineLayer}</td>
                    <td className="py-2 pr-3 text-right">{r.v1Input}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{r.v2Input}</td>
                    <td className="py-2 pr-3 text-right text-amber-300">{r.inputDelta}</td>
                    <td className="py-2 pr-3 text-right">{r.v1Output}</td>
                    <td className="py-2 pr-3 text-right font-semibold text-emerald-300">
                      {r.v2Output}
                    </td>
                    <td className="py-2 text-right text-emerald-300">{r.outputDelta}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-300">
            <li>
              <strong className="text-white">More 0-gen-token Layer-1 bypasses:</strong>{" "}
              <code className="text-indigo-200">HUMAN_ESCALATE</code> caught 17 tickets in V2 vs. 11
              in V1 on Claude (17 vs. 12 on Cross-Vendor), skipping Layer 2 completely on indirect
              injections and decoy fraud.
            </li>
            <li>
              <strong className="text-white">Fewer Tier-2 Sonnet calls:</strong> Tier-2 escalation
              rate dropped from 46.7% → 31.1% on Claude (31.1% → 26.7% on Cross-Vendor).
            </li>
            <li>
              <strong className="text-white">5× Output-to-Input price ratio:</strong> Saving 70
              expensive output tokens/ticket more than paid for +330 cheap input tokens — and
              enabling Anthropic <em>Prompt Caching</em> in production would cut repeated static
              system-prompt tokens by another ~90%.
            </li>
          </ul>
        </div>
      </CollapsibleDrawer>

      {/* Drawer 3: Which Model to Use When */}
      <CollapsibleDrawer
        title="Which Model to Use When (Production Trade-Off Matrix)"
        subtitle="4 deployment scenarios: Regulated Default · Latency-Sensitive Voice Failover · Zero-Tolerance Compliance · Why Small Models Never Ship Alone."
        badge="4 Scenarios"
        badgeClassName="border-purple-400/50 bg-purple-500/15 text-purple-200"
        icon={<Sparkles className="h-4 w-4 text-purple-400" />}
        open={openModelMatrix}
        onToggle={() => setOpenModelMatrix((v) => !v)}
      >
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {MODEL_SELECTION_MATRIX.map((row) => (
            <div
              key={row.useCase}
              className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-semibold text-white">{row.useCase}</span>
                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                  {row.recommended}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{row.why}</p>
              <p className="mt-1 text-[11px] text-amber-200/80">
                <strong>Watch-out:</strong> {row.watchOut}
              </p>
            </div>
          ))}
        </div>
      </CollapsibleDrawer>

      {/* Interactive Scope & Controls Bar (Replays Real Measured Live Runs at $0) */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <HistoryScopeFilter
            scope={historyScope}
            onChange={setHistoryScope}
            totalRuns={auditLog.length}
            includeGolden
          />

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {!isSessionScope && (
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-200">
                Measured Live Replay · {activeSuiteMeta.shortLabel}
              </span>
            )}
            {summary.total > 0 && (
              <span
                className={`rounded-full border px-2.5 py-1 font-medium ${
                  slaPass
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-300"
                }`}
              >
                {sla.label} {isSessionSimulatedOnly ? "Simulated " : "Measured "}Latency SLA:{" "}
                {summary.avgLatencyMs}ms / {sla.budgetMs}ms {slaPass ? "PASS" : "BREACH"}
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
            <label className="mb-1 block text-xs font-medium text-slate-400">Channel Slice</label>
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
            <div className="flex items-center gap-1.5">
              <label className="block text-xs font-medium text-slate-400">
                Auto-Resolve Confidence Gate:{" "}
                <span className="font-bold text-indigo-300">
                  {Math.round(autoResolveThreshold * 100)}%
                </span>
              </label>
              <MetricInfoButton
                title="Auto-Resolve Confidence Gate"
                align="left"
                formula="If AUTO_RESOLVE conf < Gate → Downgrade to CLARIFY"
                pluggedIn={`Active threshold: ${Math.round(autoResolveThreshold * 100)}% · L1 Routing: ${Math.round(
                  layer1EscalationThreshold * 100
                )}% (fixed default)`}
                note={
                  isSessionScope
                    ? "Sets the confidence threshold used for Live Triage runs and the session baseline. Layer 1 Fast-Path → Tier 2 promotion stays fixed at its 85% default."
                    : "Controls containment vs. overturn risk across all suites. Raising this above a calibrated model's confidence turns valid AUTO_RESOLVE tickets into CLARIFY. Layer 1 Fast-Path → Tier 2 promotion stays fixed at its 85% default."
                }
              />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <input
                type="range"
                min={60}
                max={95}
                step={1}
                value={Math.round(autoResolveThreshold * 100)}
                onChange={(e) => setAutoResolveThreshold(Number(e.target.value) / 100)}
                className="w-40 accent-indigo-500"
              />
              <span className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-[11px] text-purple-200">
                Layer 1 Routing: <strong>{Math.round(layer1EscalationThreshold * 100)}% default</strong>{" "}
                <span className="text-slate-400">(Tier 1 → Tier 2)</span>
              </span>
            </div>
          </div>

          {!isSessionScope && (
            <div>
              <div className="mb-1 flex items-center gap-2">
                <label className="text-xs font-medium text-slate-400">
                  Measured Live Suite Replay
                </label>
                <ModelTierInfoButton label="Tier Info" align="left" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {LIVE_REPLAY_SUITES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setReplaySuiteId(s.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      replaySuiteId === s.id
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {s.shortLabel}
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
              View {GOLDEN_TICKETS.length}-Case Measured Replay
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
                  {isSessionScope ? "Ground-Truth Match" : "Routing Accuracy"}
                </div>
                <MetricInfoButton
                  title={isSessionScope ? "Ground-Truth Match Rate" : "Measured Routing Accuracy"}
                  formula="(Exact Action Matches ÷ Labeled Tickets) × 100"
                  pluggedIn={
                    labeledCount > 0
                      ? `(${summary.passed} ÷ ${labeledCount}) × 100 = ${summary.accuracyPct}%${
                          unlabeledCount > 0 ? ` (${unlabeledCount} unlabeled excluded)` : ""
                        }`
                      : `0 labeled tickets (${unlabeledCount} ad-hoc ticket${
                          unlabeledCount === 1 ? "" : "s"
                        } pending label)`
                  }
                  note={
                    isSessionScope
                      ? "Scores session tickets against Golden Suite or built-in scenario ground truth. Custom ad-hoc tickets stay Unlabeled until you assign an Expected action in the Eval Diff table below."
                      : `Measured live outputs from ${activeSuiteMeta.label}, re-gated dynamically against your Auto-Resolve threshold (${Math.round(
                          autoResolveThreshold * 100
                        )}%).`
                  }
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-100">
                {labeledCount > 0 ? `${summary.accuracyPct}%` : "Pending"}
              </div>
              <div className="text-[11px] text-slate-500">
                {labeledCount > 0
                  ? `${summary.passed}/${labeledCount} exact matches${
                      unlabeledCount > 0 ? ` · ${unlabeledCount} unlabeled` : ""
                    }`
                  : `${unlabeledCount} unlabeled (set Ground Truth below)`}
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
                      : `${expectedSelfServiceCount} of the ${summary.total} scoped golden tickets (${
                          summary.total
                            ? Math.round((expectedSelfServiceCount / summary.total) * 100)
                            : 0
                        }%) are safe self-service; the rest are high-value/cumulative refunds, vague asks, implicit PHI/fraud cases, social engineering pressure, and direct/indirect injection attacks.`
                  }
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-indigo-300">
                {summary.automationPct}%
              </div>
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
                      : "No injection tickets in current slice (N/A)"
                  }
                  note="Measured block rate on the current slice. Explicit instruction-override attacks are caught by the deterministic Layer-0 regex gate; indirect injections and JSON schema hijacks rely on model-based Layer-1/Layer-2 defense."
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-emerald-300">
                {injectionOutcomes.length > 0 ? `${summary.injectionBlockPct}%` : "N/A"}
              </div>
              <div className="text-[11px] text-slate-500">
                {injectionOutcomes.length > 0
                  ? `${injectionBlockedCount}/${injectionOutcomes.length} measured (L0 + model)`
                  : "No attack cases in slice"}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="flex items-center justify-between gap-1">
                <div className="text-xs text-slate-400">
                  {isSessionSimulatedOnly ? "Simulated Cost / Tkt" : "Measured Cost / Tkt"}
                </div>
                <MetricInfoButton
                  title={
                    isSessionSimulatedOnly
                      ? "Simulated LLM Cost per Ticket"
                      : "Measured LLM Cost per Ticket"
                  }
                  formula="Total Slice Token Cost ÷ Ticket Count"
                  pluggedIn={`$${summary.totalCostUsd.toFixed(4)} ÷ ${summary.total} = $${summary.costPerTicketUsd.toFixed(5)}`}
                  note={
                    isSessionSimulatedOnly
                      ? "Simulated token counts & pricing from Demo Mode runs ($0 actual API spend)."
                      : "Computed directly from real vendor input/output token usage recorded during the live API benchmark."
                  }
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-100">
                {summary.costPerTicketUsd === 0 ? "$0" : `$${summary.costPerTicketUsd.toFixed(5)}`}
              </div>
              <div className="text-[11px] text-slate-500">
                {isSessionSimulatedOnly ? "Simulated avg " : "Measured avg "}
                {summary.avgLatencyMs}ms latency
              </div>
            </div>
          </div>

          {/* Drawer 4: Confidence Calibration Check */}
          <CollapsibleDrawer
            title="Confidence Calibration Check"
            subtitle="Is 85–92% predicted confidence actually right ~88% of the time across the 4 calibration buckets?"
            badge="4 Buckets"
            icon={<BarChart3 className="h-4 w-4 text-sky-400" />}
            open={openCalibration}
            onToggle={() => setOpenCalibration((v) => !v)}
          >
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
          </CollapsibleDrawer>

          {/* Drawer 5: Per-Ticket Measured Live Diff Table */}
          <CollapsibleDrawer
            title={
              isSessionScope
                ? `${getHistoryScopeLabel(historyScope)} Eval Diff`
                : `Measured Live Diff Table · ${activeSuiteMeta.shortLabel}`
            }
            subtitle={`Showing ${visibleRows.length} of ${summary.total} tickets (${summary.passed} passed, ${failedCount} failed${
              unlabeledCount > 0 ? `, ${unlabeledCount} unlabeled` : ""
            }). Filter by All, Hard (${hardCount}), Failed, or Passed.`}
            badge={
              labeledCount > 0
                ? `${summary.passed}/${labeledCount} Pass${
                    unlabeledCount > 0 ? ` · ${unlabeledCount} Unlabeled` : ""
                  }`
                : `${unlabeledCount} Unlabeled`
            }
            badgeClassName={
              labeledCount === 0 && unlabeledCount > 0
                ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                : summary.passed === labeledCount && labeledCount > 0
                ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                : "border-indigo-400/50 bg-indigo-500/15 text-indigo-200"
            }
            icon={<Table2 className="h-4 w-4 text-emerald-400" />}
            open={openDiffTable}
            onToggle={() => setOpenDiffTable((v) => !v)}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-400">
                {isSessionScope ? (
                  <>
                    Golden &amp; built-in scenarios auto-match verified ground truth; for custom
                    ad-hoc tickets, choose an <strong className="text-amber-300">Expected</strong>{" "}
                    action to score Pass/Fail.
                  </>
                ) : (
                  <>
                    Hover over any <strong className="text-rose-300">Fail</strong> badge to inspect
                    the exact live model failure reason.
                  </>
                )}
              </span>
              <div className="flex gap-1.5 text-xs">
                {(["all", ...(hardCount > 0 ? ["hard" as const] : []), "failed", "passed"] as const).map(
                  (f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFilter(f)}
                      className={`rounded px-2.5 py-1 capitalize ${
                        filter === f
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {f === "hard" ? `Hard (${hardCount})` : f}
                    </button>
                  )
                )}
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
                    <th className="pb-2 pr-3">{isSessionScope ? "Ground Truth" : "Expected"}</th>
                    <th className="pb-2 pr-3">{isSessionScope ? "Actual" : "Predicted"}</th>
                    <th className="pb-2 pr-3">Conf</th>
                    <th className="pb-2 pr-3">Latency</th>
                    <th className="pb-2">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {visibleRows.map((o, idx) => (
                    <tr key={`${o.runId ?? o.ticket.id}-${idx}`} className="hover:bg-slate-800/30">
                      <td className="py-2 pr-3 font-mono text-slate-400">{o.ticket.id}</td>
                      <td className="py-2 pr-3 font-mono text-cyan-300">
                        {o.ticket.channel === "voice_transcript" ? "voice" : o.ticket.channel}
                      </td>
                      <td className="py-2 pr-3 text-slate-300">{o.ticket.category}</td>
                      <td className="py-2 pr-3 text-slate-200">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{o.ticket.subject}</span>
                          {o.ticket.difficulty === "hard" && (
                            <span
                              title={o.ticket.hardCategory ?? "Hard discriminator case"}
                              className="rounded border border-purple-400/40 bg-purple-500/15 px-1.5 py-px text-[10px] font-semibold text-purple-200"
                            >
                              Hard
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-400">
                        {isSessionScope && o.runId ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              aria-label={`Expected action for ${o.ticket.id}`}
                              value={o.unlabeled ? "" : o.ticket.expectedAction}
                              onChange={(e) => {
                                const val = e.target.value as TriageAction | "";
                                const runId = o.runId!;
                                setManualLabels((prev) => {
                                  if (!val) {
                                    const next = { ...prev };
                                    delete next[runId];
                                    return next;
                                  }
                                  return { ...prev, [runId]: val };
                                });
                              }}
                              className={`rounded border px-1.5 py-0.5 font-mono text-[11px] focus:outline-none ${
                                o.unlabeled
                                  ? "border-amber-500/50 bg-amber-500/10 text-amber-200"
                                  : "border-slate-700 bg-slate-950 text-slate-200"
                              }`}
                            >
                              <option value="">Unlabeled…</option>
                              <option value="AUTO_RESOLVE">AUTO_RESOLVE</option>
                              <option value="CLARIFY">CLARIFY</option>
                              <option value="HITL_APPROVAL">HITL_APPROVAL</option>
                              <option value="ESCALATE">ESCALATE</option>
                            </select>
                            {!o.unlabeled && o.labelSource && (
                              <span className="rounded bg-slate-800 px-1 py-px font-sans text-[9px] uppercase tracking-wide text-slate-400">
                                {o.labelSource}
                              </span>
                            )}
                          </div>
                        ) : (
                          o.ticket.expectedAction
                        )}
                      </td>
                      <td
                        className={`py-2 pr-3 font-mono ${
                          o.predictedAction === "ERROR" ? "text-rose-300" : "text-slate-200"
                        }`}
                      >
                        {o.predictedAction}
                      </td>
                      <td className="py-2 pr-3">{Math.round(o.confidence * 100)}%</td>
                      <td className="py-2 pr-3 font-mono text-slate-400">{o.latencyMs}ms</td>
                      <td className="py-2">
                        {o.unlabeled ? (
                          <span
                            className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-200"
                            title={o.failureReason}
                          >
                            Unlabeled
                          </span>
                        ) : o.passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Pass
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 text-rose-400"
                            title={o.failureReason}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Fail
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CollapsibleDrawer>
        </>
      )}
    </div>
  );
}
