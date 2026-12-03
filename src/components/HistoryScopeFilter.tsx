"use client";

import { History } from "lucide-react";
import { GOLDEN_TICKETS } from "@/data/goldenDataset";
import type { AuditHistoryScope, HistoryScope, TriageResult } from "@/lib/types";

export function sliceAuditRuns(
  auditLog: TriageResult[],
  scope: HistoryScope | AuditHistoryScope
): TriageResult[] {
  if (scope === "last_1") return auditLog.slice(0, 1);
  if (scope === "last_3") return auditLog.slice(0, 3);
  return auditLog;
}

export function getHistoryScopeLabel(scope: HistoryScope | AuditHistoryScope): string {
  switch (scope) {
    case "golden":
      return `${GOLDEN_TICKETS.length}-Case Golden Suite`;
    case "last_1":
      return "Last Ticket";
    case "last_3":
      return "Last 3 Tickets";
    case "full_history":
      return "Full History";
  }
}

interface Props {
  scope: HistoryScope;
  onChange: (next: HistoryScope) => void;
  totalRuns: number;
  includeGolden?: boolean;
  label?: string;
}

export function HistoryScopeFilter({
  scope,
  onChange,
  totalRuns,
  includeGolden = false,
  label = "Ticket Scope",
}: Props) {
  const effectiveScope: HistoryScope =
    !includeGolden && scope === "golden" ? "full_history" : scope;

  const options: Array<{ id: HistoryScope; label: string; count?: number }> = [
    ...(includeGolden ? [{ id: "golden" as const, label: "Golden Suite", count: GOLDEN_TICKETS.length }] : []),
    { id: "last_1", label: "Last Ticket", count: Math.min(1, totalRuns) },
    { id: "last_3", label: "Last 3 Tickets", count: Math.min(3, totalRuns) },
    { id: "full_history", label: "Full History", count: totalRuns },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
        <History className="h-3.5 w-3.5 text-indigo-400" />
        {label}:
      </span>
      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-slate-950/90 p-1">
        {options.map((opt) => {
          const active = effectiveScope === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                active
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
              }`}
            >
              <span>{opt.label}</span>
              {opt.count !== undefined && (
                <span
                  className={`rounded px-1.5 py-px font-mono text-[10px] ${
                    active
                      ? "bg-indigo-500/60 text-indigo-50"
                      : "bg-slate-800/90 text-slate-400"
                  }`}
                >
                  {opt.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
