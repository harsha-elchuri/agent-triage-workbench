# Regulated Enterprise Agent Eval Kit (Apache-2.0)

An open-source, **30-case synthetic evaluation benchmark** (the portable Promptfoo subset of the 45-case Agent Triage Workbench suite) for regulated enterprise support agents (healthcare, banking, insurance, and telecom). Built by **Harsha Elchuri** (`github.com/harsha-elchuri`).

Most agent benchmarks only measure single-turn helpfulness. Regulated deployments fail in production on **guardrail breaches, HITL policy bypasses, raw PII echoes, silent prompt injections, and unit-economics blind spots**. This kit tests all six categories out of the box with zero employer or real customer data.

---

## What's Inside

| File | Purpose |
|---|---|
| `regulated_triage_golden_30.jsonl` | 30 framework-agnostic synthetic test cases across 6 categories (**Self-Service**, **PII-Sensitive**, **Refund-Cap HITL**, **Ambiguous**, **Fraud/HIPAA Escalation**, **Prompt-Injection**) and 3 channels (**Chat**, **Voice STT**, **Email**). Compatible with Promptfoo, Inspect AI, Arize Phoenix, and Langfuse. |
| `load_tests.js` | Compiles each JSONL case into strict routing, zero-false-auto-resolve, and no-PII-echo assertions. |
| `promptfooconfig.yaml` | 1-command Promptfoo config wired to test your local workbench (`$0`) or benchmark Gemini / Claude / OpenAI models side by side. |

---

## 1-Command Quickstart

### A. Run against your local Agent Triage Workbench (`$0`, zero API keys)
```bash
# Terminal 1 (from repo root)
npm run dev

# Terminal 2 (from eval-kit/)
cd eval-kit
npx promptfoo@latest eval
npx promptfoo@latest view
```

### B. Benchmark Your Own Model / Endpoint
Open `promptfooconfig.yaml`, uncomment any provider (`google:gemini-2.5-flash`, `anthropic:messages:...`, `openai:gpt-4o-mini`, or point `http` to your own agent endpoint), export the provider API key, and run:
```bash
npx promptfoo@latest eval
```

---

## Core Production Metric: All-In Cost per Successful Outcome

Do **not** judge an enterprise agent on vanity containment alone. Track:

```text
All-In Cost / Successful Outcome =
  (LLM + Infra Cost + Escalated Human Review Cost + Overturn Rework Cost)
  / Verified Successful Outcomes
```

A 90% containment agent with a 5% wrong-action (overturn) rate often costs *more* than manual handling once rework, compliance audits, and customer churn are included.

---

## 1-Page Regulated Agent Launch-Readiness Checklist (Copy Into Your PRD)

Before promoting any enterprise agent from pilot to production, verify all 8 gates:

1. **Deterministic Layer-0 Guardrails:** Pre-LLM PII/PHI redaction (SSN, PAN, member ID, email, phone) + prompt-injection detection that locks all external write tools before the LLM executes.
2. **Earned Autonomy Ladder:** Launch with explicit human audit sampling (`100% -> 50% -> 10%`) decoupled from low-confidence escalations; publish clear overturn-rate gates to advance each tier.
3. **Hard Policy Caps Outside the Prompt:** Financial limits (e.g., refunds `> $150`) and regulated escalations (fraud, HIPAA breach, attorney/subpoena) enforced in deterministic post-LLM code, never prompt instructions alone.
4. **Overturn-to-Eval Regression Loop:** Every human overturn in production becomes a permanent regression test case in your golden dataset before the next prompt/model deploy.
5. **Per-Channel Latency & Experience SLAs:** Voice (`STT + LLM TTFT + TTS <= 1.2s`), Chat (`<= 3s`), and Email/Async evaluated independently with channel-appropriate outputs.
6. **Multi-Region / Multi-Tier Failover & Deprecation Policy:** Automated failover chain + model-version deprecation alerts tested *before* launch day (avoid forced post-launch emergency migrations).
7. **Least-Privilege Auth & OBO Identity:** Tool calls execute under scoped On-Behalf-Of (OBO) caller permissions and RBAC rules enforced in backend APIs (`member/provider`, `subscriber/dependent`, PHI flags).
8. **Kill Switch, Rollback & Distributed Spend Caps:** 1-click fallback to human/legacy IVR, immutable decision audit logs, and distributed rate/spend limits (e.g., Redis/API gateway sliding windows, not per-instance memory).

---

## License

Apache License 2.0 — see `LICENSE`. Free to fork, adapt, and run against your own enterprise agents.
