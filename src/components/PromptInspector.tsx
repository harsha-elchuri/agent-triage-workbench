"use client";

import { useMemo, useState } from "react";
import { Check, Code2, Copy, X } from "lucide-react";
import { redactAndInspect } from "@/lib/guardrails";
import {
  buildDecisionPrompt,
  buildSolverPrompt,
  CHANNEL_STYLE_RULES,
} from "@/lib/prompts";
import type { ChannelType, TriageResult } from "@/lib/types";

type InspectorTab = "layer1" | "layer2" | "channels";

interface Props {
  selectedChannel: ChannelType;
  subject: string;
  body: string;
  refundCapUsd: number;
  result: TriageResult | null;
  onClose: () => void;
}

const CHANNEL_ORDER: ChannelType[] = ["chat", "voice_transcript", "email"];

function isChannelSpecificLine(line: string, tab: "layer1" | "layer2"): boolean {
  if (tab === "layer1") return line.startsWith("Channel:");
  return (
    line.includes("Keep draftReply") ||
    line.includes("Format draftReply")
  );
}

export function PromptInspector({
  selectedChannel,
  subject,
  body,
  refundCapUsd,
  result,
  onClose,
}: Props) {
  const [tab, setTab] = useState<InspectorTab>("layer2");
  const [copied, setCopied] = useState(false);

  // Use the exact prompts from the last run when channel & input match the active editor;
  // otherwise compute a live preview so switching channels or templates updates immediately.
  const usingRunResult =
    result !== null &&
    result.channel === selectedChannel &&
    (result.body ?? "") === body &&
    (selectedChannel !== "email" || (result.subject ?? "") === subject);

  const previewPrompts = useMemo(() => {
    const rawText = selectedChannel === "email" ? `${subject}\n${body}` : `\n${body}`;
    const redaction = redactAndInspect(rawText);
    const l1 = buildDecisionPrompt({
      channel: selectedChannel,
      refundCapUsd,
      sanitizedText: redaction.sanitizedText,
    });
    const l2 = buildSolverPrompt({
      channel: selectedChannel,
      routeTo: "FAST_SOLVER",
      intent: "<classified_by_layer_1>",
      complexity: "simple",
      refundCapUsd,
      sanitizedText: redaction.sanitizedText,
    });
    return { l1, l2, injectionDetected: redaction.injectionDetected };
  }, [selectedChannel, subject, body, refundCapUsd]);

  const layer1Prompt = usingRunResult ? result.decisionTrace.prompt : previewPrompts.l1;
  const layer2Prompt = usingRunResult ? result.layer2Trace?.prompt : previewPrompts.l2;

  const activePrompt = tab === "layer1" ? layer1Prompt : tab === "layer2" ? layer2Prompt : undefined;

  const statusBadge = useMemo(() => {
    if (tab === "channels") {
      return {
        label: "3 Channels",
        cls: "border-slate-700 bg-slate-900 text-slate-300",
      };
    }
    if (!usingRunResult) {
      return {
        label: `Preview · ${CHANNEL_STYLE_RULES[selectedChannel].shortLabel}`,
        cls: "border-indigo-500/40 bg-indigo-500/15 text-indigo-200",
      };
    }
    if (result.redaction.injectionDetected) {
      return {
        label: "Blocked at Layer 0 · 0 tok",
        cls: "border-rose-500/40 bg-rose-500/15 text-rose-200",
      };
    }
    if (tab === "layer2" && result.layer2Trace?.status === "BYPASSED_HUMAN_ESCALATE") {
      return {
        label: "Bypassed · 0 Gen Tok",
        cls: "border-rose-500/40 bg-rose-500/15 text-rose-200",
      };
    }
    if (result.executionMode === "deterministic-demo") {
      return {
        label: "Demo Exact Payload",
        cls: "border-slate-700 bg-slate-900 text-slate-300",
      };
    }
    if (result.provider === "claude" || result.executionMode === "live-claude") {
      return {
        label: "Sent to Live Claude",
        cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
      };
    }
    return {
      label: "Sent to Live Gemini",
      cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
    };
  }, [tab, usingRunResult, result, selectedChannel]);

  async function handleCopy() {
    if (!activePrompt) return;
    try {
      await navigator.clipboard.writeText(activePrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  const channelSpec = CHANNEL_STYLE_RULES[selectedChannel];

  return (
    <div className="mb-4 rounded-xl border border-indigo-500/35 bg-slate-950/95 p-3.5 shadow-lg shadow-black/40">
      {/* Compact Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Code2 className="mr-0.5 h-3.5 w-3.5 text-indigo-400" />
          {(
            [
              { id: "layer1", label: "Layer 1 · Router" },
              { id: "layer2", label: "Layer 2 · Solver" },
              { id: "channels", label: "By Channel" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                tab === item.id
                  ? "bg-indigo-500/25 text-indigo-100 ring-1 ring-indigo-400/50"
                  : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadge.cls}`}>
            {statusBadge.label}
          </span>
          {activePrompt && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-indigo-400 hover:text-white"
              title="Copy exact prompt"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prompt inspector"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Content Area */}
      {tab === "channels" ? (
        <div className="mt-2.5 space-y-2">
          <p className="text-[11px] text-slate-400">
            Channel-specific prompt rules injected automatically into Layer 1 (tag) &amp; Layer 2 (reply format):
          </p>
          <div className="grid grid-cols-1 gap-2">
            {CHANNEL_ORDER.map((ch) => {
              const spec = CHANNEL_STYLE_RULES[ch];
              const isSelected = ch === selectedChannel;
              return (
                <div
                  key={ch}
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    isSelected
                      ? "border-emerald-500/45 bg-emerald-500/10"
                      : "border-slate-800 bg-[#04070d]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100">
                      {spec.label}{" "}
                      <span className="font-mono text-[10px] font-normal text-slate-400">
                        ({ch})
                      </span>
                    </span>
                    {isSelected && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-emerald-200/95">
                    L2 Style: &ldquo;{spec.styleInstruction}&rdquo;
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    Input: {spec.inputFormatNote}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mt-2.5 space-y-2">
          {/* 1-Line Channel Highlight Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-1.5 text-[11px]">
            <span className="text-slate-300">
              <strong className="text-emerald-300">{channelSpec.label}</strong>{" "}
              {tab === "layer1"
                ? `injects Channel: ${selectedChannel}`
                : `directive: "${channelSpec.styleInstruction}"`}
            </span>
          </div>

          {activePrompt ? (
            <pre className="max-h-56 overflow-y-auto rounded-lg border border-slate-800 bg-[#04070d] p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
              {activePrompt.split("\n").map((line, i) => {
                const highlight = isChannelSpecificLine(line, tab);
                return (
                  <span
                    key={i}
                    className={
                      highlight
                        ? "block rounded bg-emerald-500/15 px-1 text-emerald-200"
                        : "block"
                    }
                  >
                    {line || " "}
                  </span>
                );
              })}
            </pre>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 bg-[#04070d] px-3 py-3 text-xs text-slate-400">
              {usingRunResult && result.redaction.injectionDetected
                ? "Prompt blocked at Layer 0 (Prompt Injection detected) — no text was sent to the LLM."
                : "Layer 2 Solver was bypassed (mandatory HUMAN_ESCALATE) — 0 generation tokens spent and no solver prompt sent."}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
