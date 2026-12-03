"use client";

import type { ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

export interface CollapsibleDrawerProps {
  title: string;
  subtitle?: string;
  badge?: string;
  badgeClassName?: string;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  containerClassName?: string;
  children: ReactNode;
}

export function CollapsibleDrawer({
  title,
  subtitle,
  badge,
  badgeClassName = "border-slate-700 bg-slate-800/80 text-slate-300",
  icon,
  open,
  onToggle,
  containerClassName = "border-slate-800 bg-slate-900/70",
  children,
}: CollapsibleDrawerProps) {
  return (
    <div className={`overflow-hidden rounded-xl border ${containerClassName}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-800/40"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {icon}
            <h3 className="text-sm font-semibold text-white">{title}</h3>
            {badge && (
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${badgeClassName}`}
              >
                {badge}
              </span>
            )}
          </div>
          {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
        </div>

        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-700/90 bg-slate-950/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-indigo-400/70">
          <span>{open ? "Collapse" : "Expand"}</span>
          {open ? (
            <ChevronUp className="h-3.5 w-3.5 text-indigo-300" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-indigo-300" />
          )}
        </span>
      </button>

      {open && <div className="border-t border-slate-800/80 p-4">{children}</div>}
    </div>
  );
}
