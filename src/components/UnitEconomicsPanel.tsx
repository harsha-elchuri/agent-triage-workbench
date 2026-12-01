"use client";

import { useMemo, useState } from "react";
import { ArrowRight, DollarSign, TrendingDown } from "lucide-react";
import {
  getHistoryScopeLabel,
  HistoryScopeFilter,
  sliceAuditRuns,
} from "@/components/HistoryScopeFilter";
import { MetricInfoButton } from "@/components/MetricInfoButton";
import { ModelTierInfoButton } from "@/components/ModelTierInfoButton";
import { GOLDEN_TICKETS } from "@/data/goldenDataset";
import { auditRunsToGoldenTickets, runGoldenEvalSuite } from "@/lib/triageEngine";
import type {
  ChannelType,
  HistoryScope,
  RoutingStrategy,
  TriageResult,
} from "@/lib/types";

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
  autoResolveThreshold: number;
  clarifyThreshold: number;
  refundCapUsd: number;
  auditLog: TriageResult[];
  historyScope: HistoryScope;
  setHistoryScope: (s: HistoryScope) => void;
  onGoToTriage: () => void;
}

interface StrategyRow {
  label: string;
  strategy: RoutingStrategy | "manual";
  llmCostPerTicket: number;
  automationPct: number;
  overturnPct: number;
  allInPerSuccessful: number;
  monthlyTotal: number;
  annualSavingsVsManual: number;
  avgLatencyMs: number;
}

export function UnitEconomicsPanel({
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

  const scopedTickets = useMemo(() => {
    if (isSessionScope) {
      return auditRunsToGoldenTickets(
        scopedSessionRuns,
        autoResolveThreshold,
        clarifyThreshold,
        refundCapUsd
      );
    }
    return econChannel === "all"
      ? GOLDEN_TICKETS
      : GOLDEN_TICKETS.filter((t) => t.channel === econChannel);
  }, [
    isSessionScope,
    scopedSessionRuns,
    econChannel,
    autoResolveThreshold,
    clarifyThreshold,
    refundCapUsd,
  ]);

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

  const rows: StrategyRow[] = useMemo(() => {
    const manualMonthly = monthlyVolume * manualCostPerTicket;

    const evalStrategy = (label: string, strategy: RoutingStrategy): StrategyRow => {
      const s = runGoldenEvalSuite(
        scopedTickets,
        strategy,
        autoResolveThreshold,
        clarifyThreshold,
        refundCapUsd
      );
      const autoFrac = s.automationPct / 100;
      const overturnFrac = s.falseAutoResolvePct / 100;
      const escalatedFrac = 1 - autoFrac;

      const aiComputePerTicket = s.costPerTicketUsd + platformFeePerTicket;
      const humanHandlingPerTicket = escalatedFrac * manualCostPerTicket;
      const reworkPerTicket = overturnFrac * manualCostPerTicket * reworkMultiplier;
      const totalPerTicket = aiComputePerTicket + humanHandlingPerTicket + reworkPerTicket;
      const successRate = Math.max(0.5, 1 - overturnFrac);
      const allInPerSuccessful = totalPerTicket / successRate;
      const monthlyTotal = totalPerTicket * monthlyVolume;
      const annualSavingsVsManual = (manualMonthly - monthlyTotal) * 12;

      return {
        label,
        strategy,
        llmCostPerTicket: s.costPerTicketUsd,
        automationPct: s.automationPct,
        overturnPct: s.falseAutoResolvePct,
        allInPerSuccessful,
        monthlyTotal,
        annualSavingsVsManual,
        avgLatencyMs: s.avgLatencyMs,
      };
    };

    return [
      {
        label: "Manual Human Baseline",
        strategy: "manual",
        llmCostPerTicket: 0,
        automationPct: 0,
        overturnPct: 0,
        allInPerSuccessful: manualCostPerTicket,
        monthlyTotal: manualMonthly,
        annualSavingsVsManual: 0,
        avgLatencyMs: 180000,
      },
      evalStrategy("Tier 1: Low-Reasoning Only", "small"),
      evalStrategy("Tier 2: High-Reasoning Only", "frontier"),
      evalStrategy("Confidence-Routed Hybrid (Tier 1 → Tier 2)", "routed"),
    ];
  }, [
    scopedTickets,
    monthlyVolume,
    manualCostPerTicket,
    platformFeePerTicket,
    reworkMultiplier,
    autoResolveThreshold,
    clarifyThreshold,
    refundCapUsd,
  ]);

  const routed = rows[3];
  const frontier = rows[2];
  const llmSavingsPct =
    frontier.llmCostPerTicket > 0
      ? Math.round(((frontier.llmCostPerTicket - routed.llmCostPerTicket) / frontier.llmCostPerTicket) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* Scope + Channel Baseline Bar */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <HistoryScopeFilter
            scope={historyScope}
            onChange={setHistoryScope}
            totalRuns={auditLog.length}
            includeGolden
          />

          {observedSessionStats && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-200">
                Observed ({observedSessionStats.count} {observedSessionStats.count === 1 ? "run" : "runs"}):{" "}
                <strong>
                  {observedSessionStats.liveCount === 0
                    ? "$0"
                    : `$${observedSessionStats.avgCost.toFixed(5)}`}
                </strong>
                /tkt · <strong>{observedSessionStats.autoPct}%</strong> auto ·{" "}
                <strong>{observedSessionStats.avgLatency}ms</strong>
              </span>
            </div>
          )}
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
            Run one or more tickets in Live Triage (Stages A+B) to model unit economics from your
            last ticket, last 3 tickets, or full session history.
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
      ) : (
        <>
          {/* Assumption Sliders */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4 md:grid-cols-4">
            <div>
              <label className="text-xs text-slate-400">
                Monthly Tickets: <strong className="text-slate-100">{monthlyVolume.toLocaleString()}</strong>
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
                Manual Agent Cost: <strong className="text-slate-100">${manualCostPerTicket.toFixed(2)}</strong>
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
                Platform/Infra Fee: <strong className="text-slate-100">${platformFeePerTicket.toFixed(2)}</strong>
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
                Overturn Rework Penalty: <strong className="text-slate-100">{reworkMultiplier.toFixed(1)}×</strong>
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
                  North Star: All-In Cost / Successful Outcome (Routed)
                </div>
                <MetricInfoButton
                  title="All-In Cost / Successful Outcome"
                  formula="(LLM + Platform + Escalated% × Manual + Overturn% × Manual × Rework×) ÷ (1 − Overturn%)"
                  pluggedIn={`($${routed.llmCostPerTicket.toFixed(4)} + $${platformFeePerTicket.toFixed(2)} + ${(100 - routed.automationPct).toFixed(1)}% × $${manualCostPerTicket.toFixed(2)} + ${routed.overturnPct}% × $${(manualCostPerTicket * reworkMultiplier).toFixed(2)}) ÷ ${(100 - routed.overturnPct).toFixed(1)}% = $${routed.allInPerSuccessful.toFixed(2)}`}
                  note="Mirrors your enterprise North Star: includes both the AI cost AND the human cost of every non-automated ticket plus rework on errors."
                />
              </div>
              <div className="mt-1 text-3xl font-bold text-white">
                ${routed.allInPerSuccessful.toFixed(2)}
                <span className="ml-2 text-sm font-normal text-slate-300">
                  vs ${manualCostPerTicket.toFixed(2)} manual
                </span>
              </div>
              <p className="mt-1 text-[11px] text-emerald-200/80">
                Modeled from {scopedTickets.length}{" "}
                {isSessionScope ? `${getHistoryScopeLabel(historyScope)} ` : "Golden Suite "}
                {scopedTickets.length === 1 ? "ticket" : "tickets"}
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
                  formula="(Manual Monthly Cost − Routed Monthly Cost) × 12"
                  pluggedIn={`($${Math.round(rows[0].monthlyTotal).toLocaleString()} − $${Math.round(routed.monthlyTotal).toLocaleString()}) × 12 = ${routed.annualSavingsVsManual < 0 ? "-" : ""}$${Math.abs(Math.round(routed.annualSavingsVsManual)).toLocaleString()}`}
                  note="Updates live as you drag Monthly Tickets, Manual Agent Cost, Platform Fee, or Overturn Rework Penalty."
                />
              </div>
              <div className="mt-1 text-3xl font-bold text-white">
                {routed.annualSavingsVsManual < 0 ? "-" : ""}$
                {Math.abs(Math.round(routed.annualSavingsVsManual)).toLocaleString()}
              </div>
              <p className="mt-1 text-[11px] text-indigo-200/80">
                At {routed.automationPct}% verified automation &amp; {routed.overturnPct}% false-resolve rate
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-300">
                  Token Spend Saved by Confidence Routing
                </div>
                <MetricInfoButton
                  title="Token Spend Saved by Routing"
                  formula="((Frontier LLM/tkt − Routed LLM/tkt) ÷ Frontier LLM/tkt) × 100"
                  pluggedIn={`(($${frontier.llmCostPerTicket.toFixed(4)} − $${routed.llmCostPerTicket.toFixed(4)}) ÷ $${frontier.llmCostPerTicket.toFixed(4)}) × 100 = ${llmSavingsPct}%`}
                  note="Easy high-confidence tickets stay on the cheap Small/Decision model; only ambiguous or complex tickets escalate to Frontier."
                />
              </div>
              <div className="mt-1 text-3xl font-bold text-sky-300">{llmSavingsPct}%</div>
              <p className="mt-1 text-[11px] text-slate-400">
                Routed LLM spend (${routed.llmCostPerTicket.toFixed(4)}/tkt) vs Frontier-Only ($
                {frontier.llmCostPerTicket.toFixed(4)}/tkt)
              </p>
            </div>
          </div>

          {/* Comparison Table */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Model Routing Economics Comparison ({getHistoryScopeLabel(historyScope)})
              </h3>
              <ModelTierInfoButton label="Model Classes (Claude · GPT · Google)" align="right" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="pb-2 pr-3">Architecture</th>
                    <th className="pb-2 pr-3">LLM / Ticket</th>
                    <th className="pb-2 pr-3">Auto-Resolve</th>
                    <th className="pb-2 pr-3">False Auto</th>
                    <th className="pb-2 pr-3">All-In / Success</th>
                    <th className="pb-2 pr-3">Monthly Cost</th>
                    <th className="pb-2">Annual Savings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {rows.map((r) => {
                    const highlight = r.strategy === "routed";
                    return (
                      <tr
                        key={r.label}
                        className={highlight ? "bg-indigo-500/10 font-semibold text-white" : "text-slate-300"}
                      >
                        <td className="py-2.5 pr-3">{r.label}</td>
                        <td className="py-2.5 pr-3 font-mono">${r.llmCostPerTicket.toFixed(4)}</td>
                        <td className="py-2.5 pr-3">{r.automationPct}%</td>
                        <td className="py-2.5 pr-3">{r.overturnPct}%</td>
                        <td className="py-2.5 pr-3 font-mono text-emerald-300">
                          ${r.allInPerSuccessful.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          ${Math.round(r.monthlyTotal).toLocaleString()}
                        </td>
                        <td className="py-2.5 font-mono text-indigo-300">
                          {r.strategy === "manual"
                            ? "Baseline"
                            : `${r.annualSavingsVsManual < 0 ? "-" : ""}$${Math.abs(Math.round(r.annualSavingsVsManual)).toLocaleString()}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
