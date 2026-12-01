"use client";

import { useState } from "react";
import { Info, X } from "lucide-react";

interface Props {
  label?: string;
  align?: "left" | "right";
}

export function ModelTierInfoButton({ label = "Model Tiers", align = "right" }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Model tier classes across providers"
        className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-indigo-400 hover:text-white"
      >
        <Info className="h-3 w-3 text-indigo-300" />
        <span>{label}</span>
      </button>

      {open && (
        <div
          className={`absolute top-7 z-40 w-80 rounded-xl border border-indigo-500/40 bg-slate-950 p-3.5 text-left shadow-2xl shadow-black/80 ${
            align === "left" ? "left-0" : "right-0"
          }`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              Vendor-Neutral Model Tier Mapping
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-2.5 text-[11px]">
            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5">
              <div className="font-semibold text-emerald-300">
                Tier 1: Low-Reasoning (Fast Path &amp; Traffic Cop)
              </div>
              <p className="mt-0.5 text-[10px] text-slate-400">
                Sub-second latency, lowest token cost. Handles intent classification &amp; simple
                single-intent lookups.
              </p>
              <ul className="mt-1.5 space-y-0.5 text-slate-200">
                <li>
                  <strong className="text-slate-400">Claude:</strong> Claude Haiku
                </li>
                <li>
                  <strong className="text-slate-400">GPT:</strong> GPT-4o-mini / GPT-5-mini
                </li>
                <li>
                  <strong className="text-slate-400">Google:</strong> Gemini Flash-Lite
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5">
              <div className="font-semibold text-indigo-300">
                Tier 2: High-Reasoning (Complex Escalation)
              </div>
              <p className="mt-0.5 text-[10px] text-slate-400">
                Deep multi-step reasoning for multi-intent, negated, policy-nuanced, or
                high-overturn-risk tickets.
              </p>
              <ul className="mt-1.5 space-y-0.5 text-slate-200">
                <li>
                  <strong className="text-slate-400">Claude:</strong> Claude Sonnet / Opus
                </li>
                <li>
                  <strong className="text-slate-400">GPT:</strong> GPT-4o / GPT-5 / o3
                </li>
                <li>
                  <strong className="text-slate-400">Google:</strong> Gemini Flash (Thinking) / Pro
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
