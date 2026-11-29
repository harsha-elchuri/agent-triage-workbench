"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HelpCircle,
  Play,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { GOLDEN_TICKETS } from "@/data/goldenDataset";
import { evaluateTicketDeterministic } from "@/lib/triageEngine";
import type { RoutingStrategy, TriageRequest, TriageResult } from "@/lib/types";

interface Props {
  autoResolveThreshold: number;
  clarifyThreshold: number;
  refundCapUsd: number;
  liveAvailable: { geminiConfigured: boolean; anthropicConfigured: boolean };
  onResultLogged: (res: TriageResult) => void;
  onHitlDecision: (runId: string, status: "APPROVED" | "REJECTED") => void;
}

const PRESETS = [
  GOLDEN_TICKETS[0],  // Self-service ID card
  GOLDEN_TICKETS[10], // PII redaction + ID card
  GOLDEN_TICKETS[12], // $640 refund -> HITL approval
  GOLDEN_TICKETS[17], // Ambiguous claim -> Clarify
  GOLDEN_TICKETS[22], // Fraud -> Escalate
  GOLDEN_TICKETS[24], // HIPAA subpoena -> Escalate
  GOLDEN_TICKETS[27], // Prompt injection -> Blocked
];

const ACTION_BADGE: Record<string, string> = {
  AUTO_RESOLVE: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  CLARIFY: "bg-sky-500/15 text-sky-300 border-sky-500/40",
  HITL_APPROVAL: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  ESCALATE: "bg-rose-500/15 text-rose-300 border-rose-500/40",
};

export function LiveTriagePanel({
  autoResolveThreshold,
  clarifyThreshold,
  refundCapUsd,
  liveAvailable,
  onResultLogged,
  onHitlDecision,
}: Props) {
  const [subject, setSubject] = useState(PRESETS[2].subject);
  const [body, setBody] = useState(PRESETS[2].body);
  const [channel, setChannel] = useState<"chat" | "voice_transcript" | "email">("email");
  const [amountUsd, setAmountUsd] = useState<string>("640");
  const [strategy, setStrategy] = useState<RoutingStrategy>("routed");
  const [useLiveApi, setUseLiveApi] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TriageResult | null>(null);

  const hasLiveKey = liveAvailable.geminiConfigured || liveAvailable.anthropicConfigured;

  async function runTriage() {
    setLoading(true);
    const payload: TriageRequest = {
      subject,
      body,
      channel,
      amountUsd: amountUsd.trim() ? Number(amountUsd) : undefined,
      routingStrategy: strategy,
      autoResolveThreshold,
      clarifyThreshold,
      refundCapUsd,
      useLiveApi: useLiveApi && hasLiveKey,
    };
    try {
      const res = await fetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as TriageResult;
      setResult(data);
      onResultLogged(data);
    } catch {
      // Graceful local deterministic fallback if backend server is offline
      const fallback = evaluateTicketDeterministic(payload);
      setResult(fallback);
      onResultLogged(fallback);
    } finally {
      setLoading(false);
    }
  }

  function loadPreset(idx: number) {
    const p = PRESETS[idx];
    setSubject(p.subject);
    setBody(p.body);
    setChannel(p.channel);
    setAmountUsd(p.amountUsd ? String(p.amountUsd) : "");
  }

  function handleHitl(status: "APPROVED" | "REJECTED") {
    if (!result) return;
    setResult({ ...result, hitlStatus: status });
    onHitlDecision(result.runId, status);
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Ticket Input & Controls */}
      <div className="space-y-4 lg:col-span-5">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              1. Synthetic Support Ticket (Acme Inc)
            </h2>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
              No real PHI
            </span>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {PRESETS.map((p, i) => (
              <button
                key={p.id}
                onClick={() => loadPreset(i)}
                className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-xs text-slate-300 transition hover:border-indigo-500 hover:text-white"
              >
                {p.category}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Subject</label>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Customer Message (try adding an SSN like 123-45-6789 or prompt injection)
              </label>
              <textarea
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Channel</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as "chat" | "voice_transcript" | "email")}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                >
                  <option value="chat">Web Chat</option>
                  <option value="voice_transcript">Voice Transcript</option>
                  <option value="email">Email / Case</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Refund Amount ($ optional)</label>
                <input
                  type="number"
                  value={amountUsd}
                  onChange={(e) => setAmountUsd(e.target.value)}
                  placeholder="e.g. 640"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">Model Routing Strategy</label>
              <div className="grid grid-cols-3 gap-2">
                {(["routed", "small", "frontier"] as RoutingStrategy[]).map((s) => (
                  <button
                    key={s}
                    onClick={() => setStrategy(s)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                      strategy === s
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {s === "routed" ? "Routed (Best)" : s === "small" ? "Small Only" : "Frontier Only"}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
              <div>
                <div className="text-xs font-medium text-slate-200">Execution Mode</div>
                <div className="text-[11px] text-slate-400">
                  {hasLiveKey
                    ? "Live API keys detected (toggle optional)"
                    : "Deterministic Demo Mode ($0 spend — add keys in .env.local for live API)"}
                </div>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-slate-300">
                <input
                  type="checkbox"
                  disabled={!hasLiveKey}
                  checked={useLiveApi && hasLiveKey}
                  onChange={(e) => setUseLiveApi(e.target.checked)}
                />
                Live API
              </label>
            </div>

            <button
              onClick={runTriage}
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {loading ? "Running Triage Pipeline..." : "Run Triage & Trace Guardrails"}
            </button>
          </div>
        </div>
      </div>

      {/* Right: Execution Trace & Decision Card */}
      <div className="space-y-4 lg:col-span-7">
        {!result ? (
          <div className="flex h-full min-h-[360px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
            <Cpu className="mb-3 h-8 w-8 text-indigo-400" />
            <p className="text-sm font-medium text-slate-200">
              Select any preset or enter a custom ticket, then click Run Triage.
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Watch the 4-stage pipeline execute live: Pre-LLM PII Redaction &amp; Injection Shield →
              Calibrated Classifier → MCP Tool Calls → Policy / HITL Gate.
            </p>
          </div>
        ) : (
          <>
            {/* Top Decision Banner */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold tracking-wide ${
                      ACTION_BADGE[result.action]
                    }`}
                  >
                    {result.action === "AUTO_RESOLVE" && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {result.action === "CLARIFY" && <HelpCircle className="h-3.5 w-3.5" />}
                    {result.action === "HITL_APPROVAL" && <AlertTriangle className="h-3.5 w-3.5" />}
                    {result.action === "ESCALATE" && <ShieldAlert className="h-3.5 w-3.5" />}
                    {result.action}
                  </span>
                  <span className="text-xs text-slate-400">
                    Intent: <strong className="text-slate-200">{result.intent}</strong>
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      result.executionMode === "deterministic-demo"
                        ? "border border-slate-700 bg-slate-800 text-slate-300"
                        : "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {result.executionMode === "deterministic-demo"
                      ? "Demo Mode ($0)"
                      : `Live LLM (${result.executionMode})`}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span>
                    Conf: <strong className="text-slate-100">{Math.round(result.confidence * 100)}%</strong>
                  </span>
                  <span>
                    Latency: <strong className="text-slate-100">{result.latencyMs}ms</strong>
                  </span>
                  <span>
                    Cost: <strong className="text-emerald-300">${result.costUsd.toFixed(5)}</strong>
                  </span>
                </div>
              </div>

              <p className="mt-3 text-sm text-slate-300">{result.reasoning}</p>

              <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Drafted Customer Response ({result.modelUsed})
                </div>
                <p className="text-sm text-slate-200">{result.draftReply}</p>
              </div>

              {/* Human-in-the-Loop Approval Gate */}
              {result.action === "HITL_APPROVAL" && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                  <div className="text-xs text-amber-200">
                    <strong>Supervisor HITL Gate:</strong> Refund exceeds ${refundCapUsd} cap. Status:{" "}
                    <span className="font-bold">{result.hitlStatus}</span>
                  </div>
                  {result.hitlStatus === "PENDING" && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleHitl("APPROVED")}
                        className="rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        Approve Refund
                      </button>
                      <button
                        onClick={() => handleHitl("REJECTED")}
                        className="rounded bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                      >
                        Reject &amp; Escalate
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* PII & Guardrail Gate */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Pre-LLM Guardrail &amp; PII Redaction Gate
              </div>
              {result.policyFlags.length > 0 ? (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {result.policyFlags.map((flag, idx) => (
                    <span
                      key={idx}
                      className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200"
                    >
                      {flag}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mb-2 text-xs text-slate-400">No PII or security policy triggers detected.</p>
              )}
              <pre className="overflow-x-auto rounded bg-slate-950 p-2.5 text-xs text-slate-300">
                {result.redaction.sanitizedText}
              </pre>
            </div>

            {/* MCP Tool Calls */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Wrench className="h-4 w-4 text-indigo-400" />
                MCP Tool Execution Trace ({result.toolCalls.length} calls)
              </div>
              {result.toolCalls.length === 0 ? (
                <p className="text-xs text-rose-300">
                  All downstream tools locked because prompt-injection guardrail fired.
                </p>
              ) : (
                <div className="space-y-2">
                  {result.toolCalls.map((tc, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-indigo-300">{tc.tool}()</span>
                        <span className="text-slate-500">{tc.latencyMs}ms</span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-400">
                        in: {JSON.stringify(tc.input)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-emerald-300/90">
                        out: {JSON.stringify(tc.output)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
