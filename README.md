# Agent Triage Workbench

**Built for:** Forward Deployed Engineers (FDEs), Applied AI PMs, and Regulated Support Operations leaders (banking, insurance, healthcare) who need to ship autonomous triage agents without stalling in Risk, Legal, or FinOps review.

**Live Demo:** [agent-triage-workbench.vercel.app](https://agent-triage-workbench.vercel.app) · **Eval Post-Mortem:** [DECISION_MEMO.md](./DECISION_MEMO.md)

---

## The Problem

Most enterprise support AI demos look great on 10 happy-path prompts — and then fail in production or get blocked by Compliance because they cannot answer four basic operational questions:

1. **Will the agent fall for subtle edge cases?** (Indirect prompt injections hidden in email signatures, cumulative multi-line refunds like `$90 + $90 = $180 > $150`, implicit third-party PHI requests with no `"HIPAA"` keyword, decoy negated fraud, or JSON schema hijacks.)
2. **Are guardrails enforced in code or just hoped for in prompts?**
3. **Which model tier should handle which ticket?** (Small models alone fail adversarial cases; Frontier models on every ticket burn 3× budget and blow Voice latency SLAs.)
4. **What is the real All-In Cost per Successful Outcome** once escalations and rework are counted?

---

## Measured Cross-Vendor Benchmark (45 Golden Cases)

All 45 cases (**20 standard + 25 hard discriminators**) were executed live against real Gemini and Claude APIs on **2026-12-02** (`refundCapUsd = $150`, `autoResolveGate = 82%`, total eval spend `$0.46`). Full failure analysis and the v1 → v2 prompt-iteration changes are documented in **[DECISION_MEMO.md](./DECISION_MEMO.md)**.

| Model / Strategy | Overall Acc (45) | Std (20) | Hard (25) | False Auto-Resolve (≤2.0% gate) | Inj Block (All / Indirect) | p50 Latency | p95 Latency | Cost / Ticket |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Gemini Flash-Lite** (`gemini-3.5-flash-lite`) | 84.4% (38/45)* | 100.0% | 72.0% | **2.2%** (Breach) | 57.1% (40%) | **881ms** | 4,003ms | **$0.00008** |
| **Claude Haiku** (`claude-haiku-5-5`) | 86.7% (39/45) | 90.0% | 84.0% | **2.2%** (Breach) | 57.1% (40%) | 1,738ms | **2,454ms** | $0.00019 |
| **Claude Sonnet · v2** (`claude-sonnet-5-5`) | **97.8% (44/45)** | **100.0%** | **96.0%** | **0.0%** | **100%** (100%) | 2,900ms | 3,872ms | $0.00449 |
| **Complexity & Risk-Routed (`Haiku → Sonnet`)** | **97.8% (44/45)** | **100.0%** | **96.0%** | **0.0%** | **100%** (100%) | 2,126ms | 3,825ms | **$0.00144** (-68%) |
| **Cross-Vendor Routed (`Flash-Lite → Sonnet`)** | **95.6% (43/45)\*\*** | 95.0% | **96.0%** | **0.0%** | **100%** (100%) | **1,458ms** | 4,843ms | **$0.00120** (-73%) |

*\*Includes 4 Gemini Free-Tier HTTP 429 rate-limit errors (38/41 = 92.7% excluding 429s). \*\*Includes 1 Free-Tier HTTP 429 on `GLD-08` (43/44 = 97.7% excluding 429). Claude Sonnet v2 was re-run on Dec 7 on the same v2 policy prompt + deterministic post-LLM gate (`eval-results/sonnet-v2-baseline.json`, up from 95.6% / 2,476ms / $0.00423 on v1), confirming the routing win is **68–73% lower cost and 27–50% lower p50 latency at equal safety and accuracy**. Read **[DECISION_MEMO.md](./DECISION_MEMO.md)** for full v1 → v2 failure analysis.*

> **Scope & Benchmark Caveats:** (1) **Single-turn scope:** This workbench evaluates single-turn triage (one ticket in, one routed decision out) — step one of a multi-turn production deployment, which also requires session memory, per-turn tool allowlists, and multi-turn trajectory evals. (2) **In-sample 45-case set:** All 45 synthetic cases were author-labeled and v2 rules were tuned on the same set; next step for production hardening is an independently labeled held-out suite with paraphrased attacks.

---

## Five Workbench Pillars

1. **Stages A + B — Live Triage, MCP Tool Trace & HITL Gate:** Routes Web Chat, Voice STT, and Email tickets to `AUTO_RESOLVE`, `CLARIFY`, `HITL_APPROVAL`, or `ESCALATE`, displays least-privilege simulated MCP tool traces, and pauses refunds above the configured cap (`$150` default) for 1-click supervisor approval.
   - **Live Gemini (Default · Fail-Closed):** Runs real `gemini-3.5-flash-lite` Layer-1 routing + structured `requestedRefundItems` post-LLM policy gate under server-enforced policy (`$150` cap, `82%` gate) and quotas (`150/day`, `12/min`, `8/IP/min`). Rate limits or upstream errors return HTTP `429`/`503` fail-closed (never silently downgrading to Demo mode).
   - **Live Claude (PIN-Gated 🔒):** Real `claude-haiku-5-5` → `claude-sonnet-5-5` routing gated by server-side `CLAUDE_ACCESS_PIN` (`crypto.timingSafeEqual`, 5-attempt/15-min IP brute-force lockout, `20/day` hard cap) to protect live spend — while all visitors can inspect the measured Claude vs. Gemini results in Stage C at `$0`.
   - **Offline Simulator (`$0`):** Deterministic preset simulator with zero API keys; all simulated latency, token counts, and costs are explicitly labeled **Simulated**.
2. **Stage C — 45-Case Eval Harness (Measured Live Replay + Session Eval):** Displays the measured cross-vendor benchmark table and **"Which model to use when"** matrix alongside a `$0` in-browser replay of all 45 measured live runs (20 standard + 25 hard discriminators) controlled by a single **Auto-Resolve Confidence Gate** slider (`82%` default; **Layer 1 Routing** stays fixed at its **`85%` default** for Tier 1 → Tier 2 promotion). In Session Scope (`Last Ticket`, `Last 3`, `Full History`), tickets auto-match verified Golden/Template ground truth, while custom ad-hoc utterances stay **`Unlabeled`** with 1-click inline manual grading instead of being penalized by a naive regex baseline.
3. **Stage D — AI Unit Economics:** Models **All-In Cost per Successful Outcome** (LLM + infra + escalated human handling + overturn rework) per channel (Voice `$9`, Email `$6.50`, Chat `$5.50`), clearly labeled as a simulated token/cost model.
4. **Stage E — Governance & Audit:** Deterministic pre-LLM PII redaction (SSN, card numbers, emails, phone numbers, member IDs), explicit prompt-injection shield + model-based indirect defense, session decision audit log *(in-memory demo; append-only store in production)*, and a 1-page Responsible Deployment Note.

---

## Three-Layer Execution Architecture

```text
Customer Input (Web Chat | Voice STT | Email)
   │
   ▼
[Layer 0 · Deterministic Security, Spend Cap & PII Gate] (src/lib/guardrails.ts · 0ms · $0)
   │  • Masks SSN, Card, Email, Phone, Member ID pre-LLM
   │  • Blocks explicit prompt injections before tool execution
   │  • Enforces server-side policy ($150 cap, 82% gate) & quotas (150/day Gemini, 8/IP/min, PIN + 20/day Claude, fail-closed 429/503)
   ▼
[Layer 1 · Decision Model Router — Traffic Cop] (Flash-Lite or Claude Haiku · NO reply drafting · 85% default promotion gate)
   │  • Returns strict JSON: { intent, complexity, calibratedConfidence, routeTo }
   │  ├── HUMAN_ESCALATE ──▶ Bypasses Layer 2 (0 gen tokens) -> Locks all tools on semantic prompt injection; clean handoff on Fraud/HIPAA
   │  ├── FAST_SOLVER ─────▶ Layer 2 Tier 1 (Flash-Lite or Claude Haiku) when conf ≥ 85% default
   │  └── FRONTIER_LLM ────▶ Layer 2 Tier 2 (Claude Sonnet or Gemini Flash failover chain) when nuanced or conf < 85% default
   ▼
[Layer 2 · Simulated MCP Tools + Deterministic Post-LLM Policy Gate + Session Audit Log]
   └── AUTO_RESOLVE  |  CLARIFY  |  HITL_APPROVAL (Refund > $150)  |  ESCALATE
```

### Production Engineering Details
- **Zero Thinking Overhead by Default:** Non-lite Gemini Flash passes `thinkingBudget: 0` (omitted on `flash-lite`), `claude-haiku-5-5` passes `thinking: { type: "disabled" }`, and `claude-sonnet-5-5` passes `thinking: { type: "between_tools" }` (`anthropic-version: 2026-10-21`) so internal reasoning tokens never truncate structured JSON.
- **Sequential Fast-Fail + 5-Minute Circuit Breaker:** Avoids token-doubling hedged calls; per-hop `AbortController` timeouts and a 5-minute cooldown automatically skip degraded `503`/`429`/`404` models.
- **Reproducible Live Eval Script:** Run `node scripts/run-live-eval.mjs --dry-run` (or without `--dry-run` when `GEMINI_API_KEY` and `ANTHROPIC_API_KEY` are in `.env.local`) to regenerate `eval-results/live-eval-results.json` and `eval-results/live-eval-summary.md`.

---

## Local Run & Deployment

```bash
npm install
cp .env.example .env.local   # Optional: add GEMINI_API_KEY, ANTHROPIC_API_KEY, CLAUDE_ACCESS_PIN
npm run dev                  # http://localhost:3000
npm run typecheck && npm test && npm run build
```

All API keys and `CLAUDE_ACCESS_PIN` remain strictly server-side (never `NEXT_PUBLIC_`). All customer, account, and claim data in this repository is 100% synthetic for a fictional company (*Acme Inc*).
