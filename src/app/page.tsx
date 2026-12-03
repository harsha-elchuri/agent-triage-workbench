"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  DollarSign,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { ArchitectureCaseStudy } from "@/components/ArchitectureCaseStudy";
import { EvalHarnessPanel } from "@/components/EvalHarnessPanel";
import { GovernancePanel } from "@/components/GovernancePanel";
import { LiveTriagePanel } from "@/components/LiveTriagePanel";
import { UnitEconomicsPanel } from "@/components/UnitEconomicsPanel";
import { GOLDEN_TICKETS } from "@/data/goldenDataset";
import type { HistoryScope, TriageResult } from "@/lib/types";

type TabId = "architecture" | "triage" | "evals" | "economics" | "governance";

const GOLDEN_COUNT = GOLDEN_TICKETS.length;

const TABS: Array<{ id: TabId; label: string; badge: string; icon: typeof Activity }> = [
  { id: "architecture", label: "Case Study", badge: "Start Here", icon: BookOpen },
  { id: "triage", label: "Live Triage", badge: "Stages A+B", icon: Activity },
  { id: "evals", label: `${GOLDEN_COUNT}-Case Eval Harness`, badge: "Stage C", icon: BarChart3 },
  { id: "economics", label: "Unit Economics", badge: "Stage D", icon: DollarSign },
  { id: "governance", label: "Governance & Audit", badge: "Stage E", icon: ShieldCheck },
];

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabId>("architecture");
  // Layer 1 Router escalation gate is fixed at its 85% default (Fast Path -> Tier 2 promotion).
  const layer1EscalationThreshold = 0.85;
  const [autoResolveThreshold, setAutoResolveThreshold] = useState(0.82);
  const [clarifyThreshold] = useState(0.55);
  const [refundCapUsd, setRefundCapUsd] = useState(150);
  const [auditLog, setAuditLog] = useState<TriageResult[]>([]);
  const [historyScope, setHistoryScope] = useState<HistoryScope>("golden");
  const [liveAvailable, setLiveAvailable] = useState({
    geminiConfigured: false,
    anthropicConfigured: false,
    claudePinConfigured: false,
    dailyUsed: 0,
    dailyLimit: 50,
    claudeDailyUsed: 0,
    claudeDailyLimit: 20,
    perMinuteLimit: 5,
  });

  function refreshQuota() {
    fetch("/api/triage")
      .then((r) => r.json())
      .then((d) => setLiveAvailable((prev) => ({ ...prev, ...d })))
      .catch(() => {});
  }

  useEffect(() => {
    refreshQuota();
  }, []);

  function handleResultLogged(res: TriageResult) {
    setAuditLog((prev) => [res, ...prev].slice(0, 50));
    setHistoryScope("last_1");
    if (res.executionMode !== "deterministic-demo") {
      refreshQuota();
    }
  }

  function handleHitlDecision(runId: string, status: "APPROVED" | "REJECTED") {
    setAuditLog((prev) =>
      prev.map((item) => (item.runId === runId ? { ...item, hitlStatus: status } : item))
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Executive Header */}
      <header className="border-b border-slate-800/80 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-indigo-400" />
              <h1 className="text-lg font-bold tracking-tight text-white">
                Agent Triage Workbench
              </h1>
              <span className="rounded-full border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
                Regulated Enterprise Reference Architecture
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Built by Harsha Elchuri · Multi-Model Routing, MCP Tool Trace, {GOLDEN_COUNT}-Case Golden Evals,
              All-In Unit Economics &amp; HIPAA/PCI Guardrails
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300"
              title="Layer 1 Router promotes Fast-Path tickets to Tier 2 when confidence falls below the fixed 85% default."
            >
              L1 Routing:{" "}
              <strong className="text-purple-300">
                {Math.round(layer1EscalationThreshold * 100)}% default
              </strong>
            </span>
            <span className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300">
              Auto-Resolve Gate:{" "}
              <strong className="text-indigo-300">{Math.round(autoResolveThreshold * 100)}%</strong>
            </span>
            <span className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300">
              Refund Cap: <strong className="text-amber-300">${refundCapUsd}</strong>
            </span>
            <span className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300">
              Audit Runs: <strong className="text-emerald-300">{auditLog.length}</strong>
            </span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                  active
                    ? "border-indigo-400 text-white"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-normal text-slate-400">
                  {t.badge}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-5 py-6">
        {activeTab === "triage" && (
          <LiveTriagePanel
            layer1EscalationThreshold={layer1EscalationThreshold}
            autoResolveThreshold={autoResolveThreshold}
            clarifyThreshold={clarifyThreshold}
            refundCapUsd={refundCapUsd}
            liveAvailable={liveAvailable}
            onResultLogged={handleResultLogged}
            onHitlDecision={handleHitlDecision}
            onGoToEvals={() => setActiveTab("evals")}
          />
        )}
        {activeTab === "evals" && (
          <EvalHarnessPanel
            layer1EscalationThreshold={layer1EscalationThreshold}
            autoResolveThreshold={autoResolveThreshold}
            setAutoResolveThreshold={setAutoResolveThreshold}
            clarifyThreshold={clarifyThreshold}
            refundCapUsd={refundCapUsd}
            auditLog={auditLog}
            historyScope={historyScope}
            setHistoryScope={setHistoryScope}
            onGoToTriage={() => setActiveTab("triage")}
          />
        )}
        {activeTab === "economics" && (
          <UnitEconomicsPanel
            layer1EscalationThreshold={layer1EscalationThreshold}
            autoResolveThreshold={autoResolveThreshold}
            clarifyThreshold={clarifyThreshold}
            refundCapUsd={refundCapUsd}
            auditLog={auditLog}
            historyScope={historyScope}
            setHistoryScope={setHistoryScope}
            onGoToTriage={() => setActiveTab("triage")}
          />
        )}
        {activeTab === "governance" && (
          <GovernancePanel
            auditLog={auditLog}
            layer1EscalationThreshold={layer1EscalationThreshold}
            autoResolveThreshold={autoResolveThreshold}
            refundCapUsd={refundCapUsd}
            setRefundCapUsd={setRefundCapUsd}
            historyScope={historyScope}
            setHistoryScope={setHistoryScope}
            onGoToTriage={() => setActiveTab("triage")}
          />
        )}
        {activeTab === "architecture" && (
          <ArchitectureCaseStudy onStartExploring={() => setActiveTab("triage")} />
        )}
      </main>
    </div>
  );
}
