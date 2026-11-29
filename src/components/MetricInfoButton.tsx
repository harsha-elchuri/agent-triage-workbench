"use client";

import { useState } from "react";
import { Info, X } from "lucide-react";

interface Props {
  title: string;
  formula: string;
  pluggedIn: string;
  note?: string;
}

export function MetricInfoButton({ title, formula, pluggedIn, note }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`How ${title} is calculated`}
        className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-indigo-400 hover:text-white"
      >
        <Info className="h-3 w-3 text-indigo-300" />
        <span>Math</span>
      </button>

      {open && (
        <div className="absolute right-0 top-7 z-30 w-72 rounded-xl border border-indigo-500/40 bg-slate-950 p-3.5 text-left shadow-2xl shadow-black/70">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">{title}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-2 text-[11px]">
            <div>
              <div className="font-semibold uppercase tracking-wider text-slate-500">Formula</div>
              <div className="mt-0.5 rounded bg-slate-900 px-2 py-1 font-mono text-indigo-200">
                {formula}
              </div>
            </div>
            <div>
              <div className="font-semibold uppercase tracking-wider text-slate-500">
                Live Calculation
              </div>
              <div className="mt-0.5 rounded bg-slate-900 px-2 py-1 font-mono text-emerald-300">
                {pluggedIn}
              </div>
            </div>
            {note && <p className="leading-relaxed text-slate-400">{note}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
