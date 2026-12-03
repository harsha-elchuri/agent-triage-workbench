"use client";

import { useEffect, useRef, useState } from "react";
import { Info, X } from "lucide-react";

interface Props {
  title: string;
  formula: string;
  pluggedIn: string;
  note?: string;
  align?: "left" | "right";
}

export function MetricInfoButton({
  title,
  formula,
  pluggedIn,
  note,
  align = "right",
}: Props) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative inline-block ${open ? "z-50" : "z-10"}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`How ${title} is calculated`}
        className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-indigo-400 hover:text-white"
      >
        <Info className="h-3 w-3 text-indigo-300" />
        <span>Math</span>
      </button>

      {open && (
        <div
          className={`absolute ${
            align === "left" ? "left-0" : "right-0"
          } top-7 z-50 w-72 rounded-xl border border-indigo-500/50 bg-[#070b14] p-3.5 text-left opacity-100 shadow-2xl shadow-black/90 ring-1 ring-slate-800`}
        >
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
