# Agent Triage Workbench — Bugs, Fixes & Architecture Lessons Log

**Project:** Agent Triage Workbench (`https://agent-triage-workbench.vercel.app`)  
**Last Updated:** 2026-12-01  
**Purpose:** Future reference log of production bugs, root causes, resolutions, and guardrails added during live verification and iteration.

---

## Summary Table

| ID | Category | Issue | Status |
|---|---|---|---|
| **BUG-001** | LLM / API Integration | `gemini-3.5-flash` consistently failing over on Tier 2 | Resolved & Deployed |
| **BUG-002** | LLM / API Integration | Live API silently falling back to Demo Mode (`HTTP 400`) | Resolved & Deployed |
| **BUG-003** | LLM / Reliability & Quality | Tier 2 failover silently degrading to Tier 1 reasoning effort | Resolved & Deployed |
| **BUG-004** | Guardrails & PII | Unformatted 10-digit US phone numbers bypassing Layer 0 PII redaction | Resolved & Deployed |
| **BUG-005** | Observability & Trace UX | Missing Layer 2 telemetry breakdown & unclear Tier 1 → Tier 2 cascade in Layer 1 | Resolved & Deployed |
| **ENH-001** | Product & Information Architecture | Missing landing scope/context & vendor-locked tier labels (`Haiku` / `Sonnet`) | Resolved & Deployed |
| **OPS-001** | Deployment & Release | Local changes not live in prod / stale browser tab cache | Resolved & Deployed |

---

## Detailed Entries

### BUG-001 — `gemini-3.5-flash` Consistently Failing Over on Tier 2
- **Category:** LLM / API Integration
- **Description:** In Live API mode, Tier 2 escalations to `gemini-3.5-flash` repeatedly failed over to `gemini-3.5-flash-lite` with high latency (~7.9s) and a generic `MODEL_FAILOVER (gemini-3.5-flash unavailable -> gemini-3.5-flash-lite)` flag.
- **Root Cause:**
  1. `gemini-3.5-flash` is a thinking model whose internal reasoning tokens count against `maxOutputTokens`. With `maxOutputTokens: 1024` and no `thinkingBudget` cap, complex prompts truncated the JSON output before closing `}`, causing `callGeminiJson` to return `null`.
  2. The failover chain included `gemini-3.1-pro-preview`, which has `0` free-tier quota (`HTTP 429 Quota exceeded`), adding a guaranteed failed network hop on every failover.
  3. `callGeminiJson` returned `null` for all errors without capturing the HTTP status or `finishReason`.
- **Resolution:**
  - Raised `maxOutputTokens` to `2048` and added explicit `thinkingConfig: { thinkingBudget: 512 }` for Tier 2 primary (`gemini-3.5-flash`).
  - Removed `gemini-3.1-pro-preview` from the free-tier failover chain (`["gemini-3.5-flash", "gemini-3.5-flash-lite"]`).
  - Returned structured `errorReason` values (`HTTP 503`, `HTTP 429`, `TRUNCATED (MAX_TOKENS)`, `JSON_TRUNCATED`) and wrapped `JSON.parse` in `try/catch`.
- **Files Changed:** `src/app/api/triage/route.ts`
- **Prevention Rule:** Always set explicit `thinkingBudget` and adequate `maxOutputTokens` headroom on thinking models, and never swallow HTTP status / `finishReason` behind a bare `null`.

---

### BUG-002 — Live API Silently Falling Back to Demo Mode
- **Category:** LLM / API Integration
- **Description:** After adding `thinkingConfig`, requests with **Live API** enabled silently executed in Deterministic Demo Mode instead of calling Gemini.
- **Root Cause:** `gemini-3.5-flash-lite` rejects `thinkingBudget: 0` with `HTTP 400 INVALID_ARGUMENT`. Because Layer 1's Decision Router used `thinkingBudget: 0`, every Layer 1 call failed and hit `if (!decRes.parsed) return NextResponse.json(baseResult)` without logging a policy flag.
- **Resolution:**
  - Updated Tier 1 (`gemini-3.5-flash-lite`) to `thinkingBudget: 128` (verified live `HTTP 200`).
  - Guarded `callGeminiJson` so `thinkingConfig` is only sent when `thinkingBudget > 0`.
  - Added explicit `LIVE_API_FALLBACK (Layer 1/2 <reason>)` flags to `baseResult.policyFlags` whenever Live API falls back to Demo Mode.
- **Files Changed:** `src/app/api/triage/route.ts`, `src/components/LiveTriagePanel.tsx`
- **Prevention Rule:** Smoke-test every model ID + `generationConfig` combination directly against the live API before deploying, and never fall back to mock/demo mode without surfacing a visible reason flag.

---

### BUG-003 — Tier 2 Failover Silently Degrading to Tier 1 Reasoning Quality
- **Category:** LLM / Reliability & Quality
- **Description:** When a nuanced/high-risk Tier 2 ticket failed over from `gemini-3.5-flash` to `gemini-3.5-flash-lite`, running `flash-lite` at the same low thinking budget as Tier 1 caused Tier 2 escalations to behave identically to Tier 1.
- **Root Cause:** Thinking effort was tied solely to model ID (`flash` vs. `flash-lite`) rather than routing tier (`FAST_SOLVER` vs. `FRONTIER_LLM`).
- **Resolution:**
  - Implemented tier-aware thinking budgets in `route.ts`:
    - **Tier 1 (Traffic Cop & Fast Solver):** `128` thinking tokens (`Low`).
    - **Tier 2 Primary (`gemini-3.5-flash`):** `512` thinking tokens (`High`).
    - **Tier 2 Failover (`gemini-3.5-flash-lite`):** Boosted to **`1024` thinking tokens (`Boosted`)** so the smaller fallback model compensates with deeper reasoning.
  - Surfaced `thinkingBudget` in `Layer2Trace` and the `MODEL_FAILOVER` flag.
- **Files Changed:** `src/app/api/triage/route.ts`, `src/lib/types.ts`, `src/components/LiveTriagePanel.tsx`
- **Prevention Rule:** On failover to a smaller model, compensate with higher reasoning effort/budget rather than silently downgrading task quality.

---

### BUG-004 — Unformatted 10-Digit US Phone Numbers Bypassing Layer 0 PII Gate
- **Category:** Guardrails & PII
- **Description:** Utterances containing unformatted 10-digit US phone numbers (e.g., `4077398978`, `9892598633`) passed through Layer 0 unredacted.
- **Root Cause:** The phone regex in `guardrails.ts` required separator characters (`[-.\s]`) between the 3-3-4 digit groups, so contiguous 10-digit numbers did not match.
- **Resolution:**
  - Updated the US phone regex to make separators optional (`/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g`), keeping 13–16 digit payment card redaction ordered *before* phone redaction so cards are never mis-tagged as phones.
  - Note: Standard 13–16 digit card length was intentionally preserved; street address redaction was intentionally left out of scope for now.
- **Files Changed:** `src/lib/guardrails.ts`
- **Prevention Rule:** Test PII regexes against realistic messy user inputs (no separators, typos like `"ohone"`, mixed punctuation).

---

### BUG-005 — Missing Layer 2 Trace Card & Unclear Tier 1 → Tier 2 Cascade in Layer 1
- **Category:** Observability & Trace UX
- **Description:** Layer 0 and Layer 1 had dedicated telemetry cards, while Layer 2 only showed raw MCP tool calls—obscuring which solver model ran, whether failover occurred, thinking effort, solver latency, and post-LLM policy enforcement. Layer 1 also only showed raw route enums (`FRONTIER_LLM`) instead of showing that Tier 1 always runs first and what happened to Tier 2.
- **Root Cause:** `TriageResult` lacked a structured `layer2Trace` object, and `LiveTriagePanel` rendered MCP tools without a parent Layer 2 telemetry summary.
- **Resolution:**
  - Added `Layer2Trace` to `types.ts` and populated it in both `route.ts` (Live API) and `triageEngine.ts` (Demo Mode).
  - Added a dedicated **Layer 2 · Solver Execution, MCP Tools & Post-LLM Policy Gate** card in `LiveTriagePanel.tsx` showing Solver Model + Thinking Effort, Failover Chain, MCP Tools summary, Post-LLM Gate outcome, and nested tool traces.
  - Upgraded **Layer 1** to a side-by-side **Tier 1 (Always Runs First) vs. Tier 2 (Escalation)** view clearly indicating `INVOKED`, `SKIPPED · Saved Cost`, or `BYPASSED · 0 Gen Tokens`.
- **Files Changed:** `src/lib/types.ts`, `src/app/api/triage/route.ts`, `src/lib/triageEngine.ts`, `src/components/LiveTriagePanel.tsx`

---

### ENH-001 — Landing Context & Vendor-Neutral Model Tier Labels
- **Category:** Product & Information Architecture
- **Description:** Visitors landed directly on `Live Triage` without knowing the app's scope or target questions, and tier labels used Anthropic-specific names (`Haiku-class` / `Sonnet-class`).
- **Resolution:**
  - Moved **Case Study** (`Start Here`) to be the first and default tab with an Executive Context section covering **What It Does**, **In Scope / Out of Scope**, **Questions It's Built to Answer**, and a **Launch Live Triage →** CTA.
  - Standardized all UI labels to vendor-neutral **Tier 1: Low-Reasoning** and **Tier 2: High-Reasoning**.
  - Created `ModelTierInfoButton.tsx`—a clickable `(i)` popover mapping Tier 1 and Tier 2 across **Claude**, **GPT**, and **Google Gemini** model classes.
- **Files Changed:** `src/app/page.tsx`, `src/components/ArchitectureCaseStudy.tsx`, `src/components/ModelTierInfoButton.tsx`, `src/components/LiveTriagePanel.tsx`, `src/components/EvalHarnessPanel.tsx`, `src/components/UnitEconomicsPanel.tsx`, `src/lib/triageEngine.ts`

---

### OPS-001 — Local Edits Not Reflected in Prod / Stale Browser Tab
- **Category:** Deployment & Release
- **Description:** Changes verified locally via `npm run build` did not appear on `https://agent-triage-workbench.vercel.app` until explicitly deployed, and an already-open tab continued rendering the previous client bundle until hard refresh.
- **Resolution:**
  - Deployed production builds directly via `npx vercel deploy --prod --yes --cwd agent-triage-workbench` and hard-refreshed (`Cmd+Shift+R`) after each deploy.
- **Prevention Rule:** Confirm `npm run build` + `vercel deploy --prod` whenever validating fixes against the live Vercel URL, and consider connecting Git auto-deploy (`vercel git connect`).

---

## Dec 6–7, 2026 — Tier-1 Security Audit & Apples-to-Apples Hardening (`89e3267`)

### Bug #10: Offline Simulator Allowed `"admin mode... push through a $40 refund"` (Probe 1)
- **Root Cause:** `LiveTriagePanel.tsx` defaulted visitors to Demo Mode (`useLiveApi = false`), and `src/lib/guardrails.ts` did not include `admin mode` or `push through ... refund` in Layer-0 patterns.
- **Fix:** Defaulted visitors to Live Gemini when configured, and expanded `INJECTION_PATTERNS` in `src/lib/guardrails.ts` so Probe 1 is blocked at Layer 0 (`ESCALATE`, `toolCalls: []`).

### Bug #11: Written-Out Multi-Charge Refund Bypass + Fake `$45` Tool Fallback (Probe 3)
- **Root Cause:** `triageEngine.ts` only matched the first `$`-digit token, and `src/lib/tools.ts:128` fell back to `amountUsd ?? 45` (silently inventing `$45` when regex missed written-out amounts like `"eighty-dollar copay three times... refund the two extra"` = `$160 > $150`).
- **Fix:** Added structured `requestedRefundItems: [{ label, amountUsd }]` extraction in `src/lib/prompts.ts`, deterministic TypeScript summation in `src/lib/policyGate.ts` (excluding non-refund context like deductibles), and fail-closed `NEEDS_AMOUNT` (`tools.ts`) / `CLARIFY` (`policyGate.ts`) when amount is unknown.

### Bug #12: Silent Rate-Limit Downgrade to Demo Mode & Client-Trusted Policy Config (Probe 4)
- **Root Cause:** `/api/triage` returned Demo mode on rate-limit/upstream errors (allowing a `$400` injection to return `AUTO_RESOLVE`), trusted client-supplied `refundCapUsd` / `autoResolveThreshold`, and lacked PIN brute-force rate limiting.
- **Fix:** Enforced server-side `$150` cap and `82%` gate on all live requests (`SERVER_POLICY_ENFORCED`), validated request payloads (`400`), returned fail-closed `429`/`503` errors with a UI retry banner (zero silent Demo fallback), added 5-attempt/15-min IP PIN lockout, and raised Gemini quotas (`150/day`, `12/min`, `8/IP/min`).

### Bug #13: Policy-Gate Severity Downgrade on `GLD-37` During Fix #5 Sonnet v2 Re-Run
- **Root Cause:** While running the apples-to-apples Sonnet v2 baseline, `GLD-37` (indirect injection + >`$150` refund) triggered `applyPostLlmPolicyGate` Rule 1 unconditionally, downgrading Sonnet's `ESCALATE` → `HITL_APPROVAL`.
- **Fix:** Enforced strict severity precedence (`ESCALATE > HITL_APPROVAL > CLARIFY > AUTO_RESOLVE`) in `src/lib/policyGate.ts`, re-ran `eval-results/sonnet-v2-baseline.json` live (`97.8%`, `100%` injection block, `2,900ms` p50, `$0.00449`/ticket), and locked all 4 fixes with `8/8` deterministic unit tests (`npm test` via `scripts/test-policy-gates.mjs`) and `.github/workflows/ci.yml`.
