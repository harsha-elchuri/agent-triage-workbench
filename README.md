# Agent Triage Workbench — Regulated Enterprise AI Reference App

Built by **Harsha Elchuri** (Applied AI Product Manager & Forward Deployed AI Leader) to demonstrate end-to-end production agent engineering across five pillars:

1. **Stage A — Calibrated Triage & Structured Decisions:** Routes incoming tickets to `AUTO_RESOLVE`, `CLARIFY`, `HITL_APPROVAL`, or `ESCALATE` based on confidence thresholds and policy rules.
2. **Stage B — Least-Privilege MCP Tool Trace + HITL:** Displays structured tool invocations (`lookup_account`, `search_policy_kb`, `check_refund_eligibility`, `create_escalation_ticket`) and pauses refunds above the configured cap (`$150` default) for 1-click supervisor approval.
3. **Stage C — 30-Ticket Golden Eval Harness:** Live threshold-tuning suite computing routing accuracy, automation rate, false auto-resolve guardrail (`<= 2.0%`), confidence calibration buckets, and 100% prompt-injection block rate.
4. **Stage D — Multi-Model Routing & AI Unit Economics:** Compares Small/Decision-Only vs. Frontier-Only vs. Confidence-Routed Hybrid vs. Manual Baseline using **All-In Cost per Successful Outcome** (LLM + infra + escalated human review + overturn rework).
5. **Stage E — Regulated-Industry Governance:** Deterministic pre-LLM PII redaction (SSN, cards, emails, phone numbers, member IDs), prompt-injection shield, immutable decision audit log, and a 1-page Responsible Deployment Note.

## Zero-Spend Demo Mode + Optional Live Dual-Model API Mode

- **Out of the box (`$0`):** Runs completely deterministically with zero API keys required (and explicitly displays `$0` cost) so recruiters and interviewers can click through every flow freely.
- **Live Dual-Model Mode (Optional):** Copy `.env.example` to `.env.local` and set `GEMINI_API_KEY` and/or `ANTHROPIC_API_KEY`. Keys stay strictly server-side inside `/api/triage` and PII is always masked before any external model call.

## Multi-Tier Routing, Latency SLA & Failover Architecture

The live triage pipeline (`src/app/api/triage/route.ts`) is designed to stay under a **2,500 ms** latency target for interactive Web Chat and Voice channels while running on **$0 Free Tier** Gemini APIs without wasting tokens on duplicate/hedged calls.

### 1. Three-Layer Execution Pipeline
- **Layer 0 — Deterministic Security, Spend Cap & PII Gate (`src/lib/guardrails.ts`):** Runs before any LLM call. Masks SSNs, payment cards, emails, US phone numbers (formatted or contiguous 10-digit), and member IDs; blocks prompt-injection attempts with `0` tokens spent; enforces free-tier rate limits (`50/day`, `5/min`, `3/IP/min`, `1,500`-char cap).
- **Layer 1 — Decision Model Router (`gemini-3.5-flash-lite`):** Lightweight "Traffic Cop" that returns strict JSON (`intent`, `complexity`, `calibratedConfidence`, `routeTo`) with `maxOutputTokens: 256` and **no reply drafting**. Mandatory regulated escalations (`HUMAN_ESCALATE`) bypass Layer 2 completely (**0 generation tokens**).
- **Layer 2 — Tiered Solver & Post-LLM Policy Gate:**
  - **Tier 1 (Fast Path):** `gemini-3.5-flash-lite` → failover `gemini-flash-latest`
  - **Tier 2 (Nuanced / Multi-Intent):** `gemini-flash-latest` → failover `gemini-3-flash-preview` → last-resort `gemini-3.5-flash-lite`
  - **Deterministic Post-LLM Gate:** Enforces hard policy rules (such as the autonomous refund cap → `HITL_APPROVAL`) after generation, regardless of LLM output.

### 2. Reasoning as a Last Resort (`0` Thinking Tokens by Default)
- Thinking tokens add 1–5s+ of latency on Flash models. By default, **both Layer 1 and Layer 2 run with `0` thinking tokens**:
  - Non-lite Flash models (`gemini-flash-latest`, `gemini-3-flash-preview`) pass `thinkingConfig: { thinkingBudget: 0 }`.
  - `gemini-3.5-flash-lite` omits `thinkingConfig` (it rejects `thinkingBudget: 0` with `HTTP 400` and already defaults to `0` thinking tokens when omitted).
- **Last-resort reasoning retry:** Reasoning (`thinkingBudget: 256`, `maxOutputTokens: 1024`) is triggered **only** if the final fallback candidate returns malformed or truncated JSON.

### 3. Channel-Aware Fast-Fail Timeouts & 5-Minute Circuit Breaker (Zero Token Waste)
Rather than firing parallel hedged requests (which double token spend and RPM quota consumption), failover stays strictly sequential with two latency guardrails:
- **Per-hop `AbortController` timeouts:**
  - **Layer 1 Router:** `1,600 ms`
  - **Layer 2 Primary Hop:** `850 ms` (Voice) · `1,000 ms` (Web Chat) · `2,500 ms` (Email) — prevents a hanging `503` primary from stalling requests for 10+ seconds.
  - **Layer 2 Secondary Flash Hop:** `1,600 ms` (Voice/Chat) · `3,000 ms` (Email)
  - **Layer 2 Final Fallback:** `2,200 ms` (Voice/Chat) · `4,000 ms` (Email)
- **5-Minute Per-Model Circuit Breaker:** Whenever a non-final model returns `HTTP 503`, `HTTP 429`, or `TIMEOUT`, it is placed in a **5-minute in-memory cooldown**. Subsequent requests skip the degraded hop in `0 ms` and route directly to the next healthy candidate in the chain (logging `MODEL_FAILOVER (... 5m cooldown -> ...)`), automatically re-probing the primary after 5 minutes.
  - *(Note: In-memory cooldowns reset on serverless cold starts; replace with Redis/KV in multi-region production.)*

### 4. Channel-Adaptive Prompts & Observability
- **Single Source of Truth (`src/lib/prompts.ts`):** Both Live Gemini calls and Deterministic Demo Mode build prompts from shared `buildDecisionPrompt()` and `buildSolverPrompt()` helpers with per-channel reply directives (`chat`, `voice_transcript`, `email`).
- **Collapsible Prompt Inspector (`src/components/PromptInspector.tsx`):** Live Triage includes a collapsed-by-default **LLM Prompts** drawer (Layer 1, Layer 2, and side-by-side **By Channel** rules), and Stage E Audit Trail rows expand on click to show historical prompts.
- **Session History Filters (Stages C, D & E):** Synced **Last Ticket**, **Last 3 Tickets**, and **Full History** filters (alongside the **30-Case Golden Suite** in Stages C & D) let you evaluate, model unit economics, and audit either individual runs or full session history.

## Local Run & Vercel Deploy

```bash
npm install
npm run dev       # http://localhost:3000
npm run build     # Production build verification
```

Deploy to Vercel (`$0` hobby tier) with zero additional infrastructure required. All data in this app is 100% synthetic for a fictional company (*Acme Inc*).
