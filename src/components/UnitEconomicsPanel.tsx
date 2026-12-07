"use client";

import { useMemo, useState } from "react";
import { ArrowRight, Coins, DollarSign, Table2, TrendingDown } from "lucide-react";
import { CollapsibleDrawer } from "@/components/CollapsibleDrawer";
import {
  getHistoryScopeLabel,
  HistoryScopeFilter,
  sliceAuditRuns,
} from "@/components/HistoryScopeFilter";
import { MetricInfoButton } from "@/components/MetricInfoButton";
import { ModelTierInfoButton } from "@/components/ModelTierInfoButton";
import { GOLDEN_TICKETS } from "@/data/goldenDataset";
import { V1_TO_V2_DELTAS } from "@/data/liveBenchmarks";
import { LIVE_REPLAY_DATA, type LiveReplaySuiteId } from "@/data/liveEvalReplay";
import { evaluateAuditRuns, evaluateLiveReplaySuite } from "@/lib/triageEngine";
import type { ChannelType, HistoryScope, TriageResult } from "@/lib/types";

type EconChannel = "all" | ChannelType;

const CHANNEL_PRESETS: Record<
  EconChannel,
  { label: string; defaultManualCost: number; defaultVolume: number }
> = {
  all: { label: "Blended Omnichannel", defaultManualCost: 6.5, defaultVolume: 50000 },
  voice_transcript: { label: "Voice IVR ($9/call)", defaultManualCost: 9.0, defaultVolume: 30000 },
  chat: { label: "Web Chat ($5.50/chat)", defaultManualCost: 5.5, defaultVolume: 40000 },
  email: { label: "Email / Case ($6.50/case)", defaultManualCost: 6.5, defaultVolume: 20000 },
};

interface Props {
  layer1EscalationThreshold: number;
  autoResolveThreshold: number;
  clarifyThreshold: number;
  refundCapUsd: number;
  auditLog: TriageResult[];
  historyScope: HistoryScope;
  setHistoryScope: (s: HistoryScope) => void;
  onGoToTriage: () => void;
}

interface EconomicsRow {
  id: string;
  label: string;
  sublabel?: string;
  llmCostPerTicket: number;
  automationPct: number;
  overturnPct: number;
  allInPerSuccessful: number;
  monthlyTotal: number;
  annualSavingsVsManual: number;
  avgLatencyMs: number;
  highlight?: boolean;
  isManual?: boolean;
}

export function UnitEconomicsPanel({
  layer1EscalationThreshold,
  autoResolveThreshold,
  clarifyThreshold,
  refundCapUsd,
  auditLog,
  historyScope,
  setHistoryScope,
  onGoToTriage,
}: Props) {
  const [econChannel, setEconChannel] = useState<EconChannel>("all");
  const [monthlyVolume, setMonthlyVolume] = useState(50000);
  const [manualCostPerTicket, setManualCostPerTicket] = useState(6.5);
  const [platformFeePerTicket, setPlatformFeePerTicket] = useState(0.08);
  const [reworkMultiplier, setReworkMultiplier] = useState(2.0);

  // Uniform collapsible drawers (all collapsed by default, matching Stage C)
  const [openComparison, setOpenComparison] = useState(false);
  const [openFinopsNotes, setOpenFinopsNotes] = useState(false);

  const isSessionScope = historyScope !== "golden";

  function selectChannel(ch: EconChannel) {
    setEconChannel(ch);
    setManualCostPerTicket(CHANNEL_PRESETS[ch].defaultManualCost);
    setMonthlyVolume(CHANNEL_PRESETS[ch].defaultVolume);
  }

  const scopedSessionRuns = useMemo(
    () => (isSessionScope ? sliceAuditRuns(auditLog, historyScope) : []),
    [auditLog, historyScope, isSessionScope]
  );

  const scopedGoldenTickets = useMemo(
    () =>
      econChannel === "all"
        ? GOLDEN_TICKETS
        : GOLDEN_TICKETS.filter((t) => t.channel === econChannel),
    [econChannel]
  );

  const observedSessionStats = useMemo(() => {
    if (!isSessionScope || scopedSessionRuns.length === 0) return null;
    const count = scopedSessionRuns.length;
    const avgCost = scopedSessionRuns.reduce((s, r) => s + r.costUsd, 0) / count;
    const avgLatency = Math.round(
      scopedSessionRuns.reduce((s, r) => s + r.latencyMs, 0) / count
    );
    const autoCount = scopedSessionRuns.filter((r) => r.action === "AUTO_RESOLVE").length;
    const liveCount = scopedSessionRuns.filter(
      (r) => r.executionMode !== "deterministic-demo"
    ).length;
    return {
      count,
      avgCost,
      avgLatency,
      autoPct: Math.round((autoCount / count) * 100),
      liveCount,
    };
  }, [isSessionScope, scopedSessionRuns]);

  const rows: EconomicsRow[] = useMemo(() => {
    const manualMonthly = monthlyVolume * manualCostPerTicket;

    const toEconomicsRow = (
      id: string,
      label: string,
      sublabel: string,
      llmCostPerTicket: number,
      automationPct: number,
      overturnPct: number,
      avgLatencyMs: number,
      highlight = false
    ): EconomicsRow => {
      const autoFrac = automationPct / 100;
      const overturnFrac = overturnPct / 100;
      const escalatedFrac = 1 - autoFrac;

      const aiComputePerTicket = llmCostPerTicket + platformFeePerTicket;
      const humanHandlingPerTicket = escalatedFrac * manualCostPerTicket;
      const reworkPerTicket = overturnFrac * manualCostPerTicket * reworkMultiplier;
      const totalPerTicket = aiComputePerTicket + humanHandlingPerTicket + reworkPerTicket;
      const successRate = Math.max(0.5, 1 - overturnFrac);
      const allInPerSuccessful = totalPerTicket / successRate;
      const monthlyTotal = totalPerTicket * monthlyVolume;
      const annualSavingsVsManual = (manualMonthly - monthlyTotal) * 12;

      return {
        id,
        label,
        sublabel,
        llmCostPerTicket,
        automationPct,
        overturnPct,
        allInPerSuccessful,
        monthlyTotal,
        annualSavingsVsManual,
        avgLatencyMs,
        highlight,
      };
    };

    const manualRow: EconomicsRow = {
      id: "manual",
      label: "Manual Human Baseline",
      sublabel: "100% human agents",
      llmCostPerTicket: 0,
      automationPct: 0,
      overturnPct: 0,
      allInPerSuccessful: manualCostPerTicket,
      monthlyTotal: manualMonthly,
      annualSavingsVsManual: 0,
      avgLatencyMs: 180000,
      isManual: true,
    };

    if (isSessionScope) {
      if (scopedSessionRuns.length === 0) return [manualRow];
      const sessionEval = evaluateAuditRuns(
        scopedSessionRuns,
        autoResolveThreshold,
        clarifyThreshold,
        refundCapUsd
      );
      const liveRuns = scopedSessionRuns.filter((r) => r.executionMode !== "deterministic-demo");
      const modeLabel =
        liveRuns.length > 0
          ? `${liveRuns.length}/${scopedSessionRuns.length} Live API runs`
          : "Demo Mode (Simulated $0 actual)";
      const sessionRow = toEconomicsRow(
        "session-observed",
        `Observed Session (${getHistoryScopeLabel(historyScope)})`,
        modeLabel,
        sessionEval.costPerTicketUsd,
        sessionEval.automationPct,
        sessionEval.falseAutoResolvePct,
        sessionEval.avgLatencyMs,
        true
      );
      return [manualRow, sessionRow];
    }

    const evalLiveSuite = (
      id: LiveReplaySuiteId,
      label: string,
      sublabel: string,
      isTwoTier: boolean,
      highlight = false
    ): EconomicsRow => {
      const s = evaluateLiveReplaySuite(
        scopedGoldenTickets,
        LIVE_REPLAY_DATA[id],
        autoResolveThreshold,
        isTwoTier
          ? {
              layer1EscalationThreshold,
              tier2FallbackRecords: LIVE_REPLAY_DATA["claude-sonnet"],
            }
          : undefined
      );
      return toEconomicsRow(
        id,
        label,
        sublabel,
        s.costPerTicketUsd,
        s.automationPct,
        s.falseAutoResolvePct,
        s.avgLatencyMs,
        highlight
      );
    };

    return [
      manualRow,
      evalLiveSuite(
        "gemini-flash-lite",
        "Gemini Flash-Lite (Single-Tier)",
        "gemini-3.5-flash-lite · measured",
        false
      ),
      evalLiveSuite(
        "claude-haiku",
        "Claude Haiku (Single-Tier)",
        "claude-haiku-5-5 · measured",
        false
      ),
      evalLiveSuite(
        "claude-sonnet",
        "Claude Sonnet (Single-Tier)",
        "claude-sonnet-5-5 · measured",
        false
      ),
      evalLiveSuite(
        "routed-claude",
        "Complexity & Risk-Routed (Haiku → Sonnet · v2)",
        "2-tier single-vendor · measured",
        true,
        true
      ),
      evalLiveSuite(
        "routed-cross-vendor",
        "Cross-Vendor Routed (Flash-Lite → Sonnet · v2)",
        "2-tier cross-vendor · measured",
        true,
        true
      ),
    ];
  }, [
    isSessionScope,
    scopedSessionRuns,
    scopedGoldenTickets,
    historyScope,
    monthlyVolume,
    manualCostPerTicket,
    platformFeePerTicket,
    reworkMultiplier,
    layer1EscalationThreshold,
    autoResolveThreshold,
    clarifyThreshold,
    refundCapUsd,
  ]);

  const primaryRow = isSessionScope
    ? rows[1] ?? rows[0]
    : rows.find((r) => r.id === "routed-claude") ?? rows[rows.length - 1];
  const sonnetRow = rows.find((r) => r.id === "claude-sonnet");
  const llmSavingsPct =
    sonnetRow && sonnetRow.llmCostPerTicket > 0
      ? Math.round(
          ((sonnetRow.llmCostPerTicket - primaryRow.llmCostPerTicket) /
            sonnetRow.llmCostPerTicket) *
            100
        )
      : 0;

  return (
    <div className="space-y-4">
      {/* Scope + Channel Baseline Bar */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <HistoryScopeFilter
            scope={historyScope}
            onChange={setHistoryScope}
            totalRuns={auditLog.length}
            includeGolden
          />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            {!isSessionScope && (
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 font-semibold text-emerald-200">
                Measured Live API Costs ({scopedGoldenTickets.length} Cases)
              </span>
            )}
            {observedSessionStats && (
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-200">
                Observed ({observedSessionStats.count}{" "}
                {observedSessionStats.count === 1 ? "run" : "runs"}
                {observedSessionStats.liveCount === 0 ? " · Simulated Demo" : " · Live API"}):{" "}
                <strong>
                  {observedSessionStats.liveCount === 0
                    ? "$0 (Simulated)"
                    : `$${observedSessionStats.avgCost.toFixed(5)}`}
                </strong>
                /tkt · <strong>{observedSessionStats.autoPct}%</strong> auto ·{" "}
                <strong>{observedSessionStats.avgLatency}ms</strong>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-slate-400">
            Channel Cost &amp; Volume Baseline
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["all", "voice_transcript", "chat", "email"] as EconChannel[]).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => selectChannel(ch)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                  econChannel === ch
                    ? "border-emerald-400 bg-emerald-500/20 text-emerald-100"
                    : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                }`}
              >
                {CHANNEL_PRESETS[ch].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Empty State for Session History */}
      {isSessionScope && auditLog.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-900/50 px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-200">
            No Live Triage tickets recorded yet for &ldquo;{getHistoryScopeLabel(historyScope)}&rdquo;.
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            Run a ticket in Live Triage (Stages A+B) to model unit economics from your Last Ticket,
            Last 3 Tickets, or Full History here.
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
              View {GOLDEN_TICKETS.length}-Case Measured Suite
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Assumption Sliders */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4 md:grid-cols-4">
            <div>
              <label className="text-xs text-slate-400">
                Monthly Tickets:{" "}
                <strong className="text-slate-100">{monthlyVolume.toLocaleString()}</strong>
              </label>
              <input
                type="range"
                min={10000}
                max={250000}
                step={5000}
                value={monthlyVolume}
                onChange={(e) => setMonthlyVolume(Number(e.target.value))}
                className="mt-1 w-full accent-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">
                Manual Agent Cost:{" "}
                <strong className="text-slate-100">${manualCostPerTicket.toFixed(2)}</strong>
              </label>
              <input
                type="range"
                min={2}
                max={14}
                step={0.5}
                value={manualCostPerTicket}
                onChange={(e) => setManualCostPerTicket(Number(e.target.value))}
                className="mt-1 w-full accent-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">
                Platform/Infra Fee:{" "}
                <strong className="text-slate-100">${platformFeePerTicket.toFixed(2)}</strong>
              </label>
              <input
                type="range"
                min={0.02}
                max={0.5}
                step={0.02}
                value={platformFeePerTicket}
                onChange={(e) => setPlatformFeePerTicket(Number(e.target.value))}
                className="mt-1 w-full accent-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">
                Overturn Rework Penalty:{" "}
                <strong className="text-slate-100">{reworkMultiplier.toFixed(1)}×</strong>
              </label>
              <input
                type="range"
                min={1}
                max={4}
                step={0.5}
                value={reworkMultiplier}
                onChange={(e) => setReworkMultiplier(Number(e.target.value))}
                className="mt-1 w-full accent-indigo-500"
              />
            </div>
          </div>

          {/* Headline Callouts */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <DollarSign className="h-4 w-4" />
                  North Star: All-In Cost / Success
                </div>
                <MetricInfoButton
                  title="All-In Cost / Successful Outcome"
                  formula="(LLM + Platform + Escalated% × Manual + Overturn% × Manual × Rework×) ÷ (1 − Overturn%)"
                  pluggedIn={`($${primaryRow.llmCostPerTicket.toFixed(5)} + $${platformFeePerTicket.toFixed(2)} + ${(100 - primaryRow.automationPct).toFixed(1)}% × $${manualCostPerTicket.toFixed(2)} + ${primaryRow.overturnPct}% × $${(manualCostPerTicket * reworkMultiplier).toFixed(2)}) ÷ ${(100 - primaryRow.overturnPct).toFixed(1)}% = $${primaryRow.allInPerSuccessful.toFixed(2)}`}
                  note="Includes measured LLM token spend, platform/infra fee, human handling of non-automated tickets, and rework penalties on false auto-resolves."
                />
              </div>
              <div className="mt-1 text-3xl font-bold text-white">
                ${primaryRow.allInPerSuccessful.toFixed(2)}
                <span className="ml-2 text-sm font-normal text-slate-300">
                  vs ${manualCostPerTicket.toFixed(2)} manual
                </span>
              </div>
              <p className="mt-1 text-[11px] text-emerald-200/80">
                {isSessionScope
                  ? `Projected from ${scopedSessionRuns.length} ${getHistoryScopeLabel(historyScope)} ${
                      scopedSessionRuns.length === 1 ? "run" : "runs"
                    }`
                  : `Measured from Haiku → Sonnet (v2) across ${scopedGoldenTickets.length} live golden cases`}
              </p>
            </div>

            <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
                  <TrendingDown className="h-4 w-4" />
                  Projected Annual Savings vs Manual
                </div>
                <MetricInfoButton
                  title="Projected Annual Savings"
                  formula="(Manual Monthly Cost − AI-Routed Monthly Cost) × 12"
                  pluggedIn={`($${Math.round(rows[0].monthlyTotal).toLocaleString()} − $${Math.round(primaryRow.monthlyTotal).toLocaleString()}) × 12 = ${primaryRow.annualSavingsVsManual < 0 ? "-" : ""}$${Math.abs(Math.round(primaryRow.annualSavingsVsManual)).toLocaleString()}`}
                  note="Updates live as you drag Monthly Tickets, Manual Agent Cost, Platform Fee, Overturn Rework Penalty, or Layer 1 / Layer 2 gates."
                />
              </div>
              <div className="mt-1 text-3xl font-bold text-white">
                {primaryRow.annualSavingsVsManual < 0 ? "-" : ""}$
                {Math.abs(Math.round(primaryRow.annualSavingsVsManual)).toLocaleString()}
              </div>
              <p className="mt-1 text-[11px] text-indigo-200/80">
                At {primaryRow.automationPct}% verified containment &amp; {primaryRow.overturnPct}%
                false auto-resolve
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-300">
                  {isSessionScope
                    ? "Observed LLM Cost / Ticket"
                    : "Token Spend Saved vs. Sonnet-Only"}
                </div>
                <MetricInfoButton
                  title={
                    isSessionScope ? "Observed LLM Cost / Ticket" : "Token Spend Saved by Routing"
                  }
                  formula={
                    isSessionScope
                      ? "Total Observed Session LLM Cost ÷ Ticket Count"
                      : "((Sonnet-Only LLM/tkt − Routed LLM/tkt) ÷ Sonnet-Only LLM/tkt) × 100"
                  }
                  pluggedIn={
                    isSessionScope
                      ? `$${primaryRow.llmCostPerTicket.toFixed(5)}/ticket across ${scopedSessionRuns.length} run(s)`
                      : sonnetRow
                      ? `(($${sonnetRow.llmCostPerTicket.toFixed(5)} − $${primaryRow.llmCostPerTicket.toFixed(5)}) ÷ $${sonnetRow.llmCostPerTicket.toFixed(5)}) × 100 = ${llmSavingsPct}%`
                      : "—"
                  }
                  note={
                    isSessionScope
                      ? "Actual token spend recorded in your selected session slice ($0 in Demo Mode)."
                      : "Measured live API savings: 2-tier routing keeps simple tickets on Haiku/Flash-Lite and sends only ~27–31% to Claude Sonnet."
                  }
                />
              </div>
              <div className="mt-1 text-3xl font-bold text-sky-300">
                {isSessionScope
                  ? primaryRow.llmCostPerTicket === 0
                    ? "$0"
                    : `$${primaryRow.llmCostPerTicket.toFixed(5)}`
                  : `${llmSavingsPct}%`}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {isSessionScope
                  ? `Avg ${primaryRow.avgLatencyMs}ms latency (${primaryRow.sublabel})`
                  : `Haiku → Sonnet ($${primaryRow.llmCostPerTicket.toFixed(5)}/tkt) vs. Sonnet-Only ($${(sonnetRow?.llmCostPerTicket ?? 0).toFixed(5)}/tkt)`}
              </p>
            </div>
          </div>

          {/* Drawer 1: Model Routing Economics Comparison Table */}
          <CollapsibleDrawer
            title={`Model Routing Economics Comparison (${getHistoryScopeLabel(historyScope)})`}
            subtitle={
              isSessionScope
                ? `Compares your ${getHistoryScopeLabel(historyScope)} observed runs against the $${manualCostPerTicket.toFixed(2)}/ticket manual baseline.`
                : `Compares all 5 measured live API architectures + Manual Baseline across ${scopedGoldenTickets.length} tickets (re-gated by L1 ${Math.round(layer1EscalationThreshold * 100)}% / L2 ${Math.round(autoResolveThreshold * 100)}%).`
            }
            badge={isSessionScope ? "Observed Session" : "Measured Live APIs"}
            badgeClassName="border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
            icon={<Table2 className="h-4 w-4 text-emerald-400" />}
            open={openComparison}
            onToggle={() => setOpenComparison((v) => !v)}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-400">
                Notice how a 2.2% false auto-resolve rate on single small models adds rework cost
                that erodes their cheaper token price.
              </span>
              <ModelTierInfoButton label="Model Classes (Claude · GPT · Google)" align="right" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="pb-2 pr-3">Architecture</th>
                    <th className="pb-2 pr-3">Measured LLM / Tkt</th>
                    <th className="pb-2 pr-3">Auto-Resolve</th>
                    <th className="pb-2 pr-3">False Auto</th>
                    <th className="pb-2 pr-3">All-In / Success</th>
                    <th className="pb-2 pr-3">Monthly Cost</th>
                    <th className="pb-2">Annual Savings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      className={
                        r.highlight
                          ? "bg-emerald-500/10 font-semibold text-white"
                          : "text-slate-300"
                      }
                    >
                      <td className="py-2.5 pr-3">
                        <div>{r.label}</div>
                        {r.sublabel && (
                          <div className="font-mono text-[10px] font-normal text-slate-400">
                            {r.sublabel}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">
                        {r.isManual ? "$0" : `$${r.llmCostPerTicket.toFixed(5)}`}
                      </td>
                      <td className="py-2.5 pr-3">{r.automationPct}%</td>
                      <td
                        className={`py-2.5 pr-3 font-mono ${
                          r.overturnPct > 2.0 ? "text-rose-300" : "text-emerald-300"
                        }`}
                      >
                        {r.overturnPct}%
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-emerald-300">
                        ${r.allInPerSuccessful.toFixed(2)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">
                        ${Math.round(r.monthlyTotal).toLocaleString()}
                      </td>
                      <td className="py-2.5 font-mono text-indigo-300">
                        {r.isManual
                          ? "Baseline"
                          : `${r.annualSavingsVsManual < 0 ? "-" : ""}$${Math.abs(
                              Math.round(r.annualSavingsVsManual)
                            ).toLocaleString()}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CollapsibleDrawer>

          {/* Drawer 2: FinOps Takeaways & Prompt Caching Math */}
          <CollapsibleDrawer
            title="FinOps Takeaways: Why Overturn Risk Beats Token Price"
            subtitle="V1 → V2 prompt-cost inversion (-28% spend), rework multiplier impact, and Prompt Caching upside in production."
            badge="Executive Brief"
            badgeClassName="border-indigo-400/50 bg-indigo-500/15 text-indigo-200"
            icon={<Coins className="h-4 w-4 text-indigo-400" />}
            open={openFinopsNotes}
            onToggle={() => setOpenFinopsNotes((v) => !v)}
          >
            <div className="space-y-3 text-xs text-slate-300">
              <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-indigo-500/25 bg-indigo-950/25 p-3 md:grid-cols-4">
                {V1_TO_V2_DELTAS.map((item) => (
                  <div key={item.metric}>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400">
                      {item.metric}
                    </div>
                    <div className="mt-0.5 font-mono font-bold text-emerald-300">{item.v2}</div>
                    <div className="text-[10px] text-indigo-300">{item.delta}</div>
                  </div>
                ))}
              </div>
              <ul className="list-disc space-y-1.5 pl-4 text-[11px]">
                <li>
                  <strong className="text-white">Rework dominates LLM compute:</strong> At $6.50
                  manual cost and 2× rework penalty, every 1% of false auto-resolves costs{" "}
                  <strong>$0.13/ticket</strong> — nearly <strong>90×</strong> the entire LLM token
                  bill ($0.00144/ticket) of Haiku → Sonnet.
                </li>
                <li>
                  <strong className="text-white">2-tier routing captures 66–72% LLM savings:</strong>{" "}
                  Only 31.1% (Haiku → Sonnet) or 26.7% (Flash-Lite → Sonnet) of tickets escalate to
                  Tier 2, while regulated/injection escalations spend 0 generation tokens.
                </li>
                <li>
                  <strong className="text-white">Next production lever — Prompt Caching:</strong>{" "}
                  Caching the static ~500–600 token Layer 1 &amp; Layer 2 system policy blocks cuts
                  repeated input token spend by another ~90% at scale.
                </li>
              </ul>
            </div>
          </CollapsibleDrawer>
        </>
      )}
    </div>
  );
}
