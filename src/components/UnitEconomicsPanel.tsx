"use client";

import { useMemo, useState } from "react";
import { DollarSign, TrendingDown } from "lucide-react";
import { MetricInfoButton } from "@/components/MetricInfoButton";
import { GOLDEN_TICKETS } from "@/data/goldenDataset";
import { runGoldenEvalSuite } from "@/lib/triageEngine";
import type { ChannelType, RoutingStrategy } from "@/lib/types";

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
}: Props) {
  const [econChannel, setEconChannel] = useState<EconChannel>("all");
  const [monthlyVolume, setMonthlyVolume] = useState(50000);
  const [manualCostPerTicket, setManualCostPerTicket] = useState(6.5);
  const [platformFeePerTicket, setPlatformFeePerTicket] = useState(0.08);
  const [reworkMultiplier, setReworkMultiplier] = useState(2.0);

  function selectChannel(ch: EconChannel) {
    setEconChannel(ch);
    setManualCostPerTicket(CHANNEL_PRESETS[ch].defaultManualCost);
    setMonthlyVolume(CHANNEL_PRESETS[ch].defaultVolume);
  }

  const scopedTickets = useMemo(
    () =>
      econChannel === "all"
        ? GOLDEN_TICKETS
        : GOLDEN_TICKETS.filter((t) => t.channel === econChannel),
    [econChannel]
  );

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
      evalStrategy("Small / Decision Model Only", "small"),
      evalStrategy("Frontier Model Only (Claude Sonnet)", "frontier"),
      evalStrategy("Confidence-Routed Hybrid (Recommended)", "routed"),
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
      {/* Per-Channel Baseline Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
        <div className="text-xs font-semibold text-slate-200">
          Channel Economics Baseline (Voice vs. Chat vs. Email)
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
            Formula: (LLM + Platform + Escalated Human Review + Overturn Rework) ÷ Correct Outcomes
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
              pluggedIn={`($${Math.round(rows[0].monthlyTotal).toLocaleString()} − $${Math.round(routed.monthlyTotal).toLocaleString()}) × 12 = $${Math.round(routed.annualSavingsVsManual).toLocaleString()}`}
              note="Updates live as you drag Monthly Tickets, Manual Agent Cost, Platform Fee, or Overturn Rework Penalty."
            />
          </div>
          <div className="mt-1 text-3xl font-bold text-white">
            ${Math.round(routed.annualSavingsVsManual).toLocaleString()}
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
        <h3 className="mb-3 text-sm font-semibold text-slate-100">
          Model Routing Economics Comparison (Small vs. Frontier vs. Routed vs. Manual)
        </h3>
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
                        : `$${Math.round(r.annualSavingsVsManual).toLocaleString()}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
