# Agent Triage Workbench — Regulated Enterprise AI Reference App

Built by **Harsha Elchuri** (Applied AI Product Manager & Forward Deployed AI Leader) to demonstrate end-to-end production agent engineering across five pillars:

1. **Stage A — Calibrated Triage & Structured Decisions:** Routes incoming tickets to `AUTO_RESOLVE`, `CLARIFY`, `HITL_APPROVAL`, or `ESCALATE` based on confidence thresholds and policy rules.
2. **Stage B — Least-Privilege MCP Tool Trace + HITL:** Displays structured tool invocations (`lookup_account`, `search_policy_kb`, `check_refund_eligibility`, `create_escalation_ticket`) and pauses refunds above the configured cap (`$150` default) for 1-click supervisor approval.
3. **Stage C — 30-Ticket Golden Eval Harness:** Live threshold-tuning suite computing routing accuracy, automation rate, false auto-resolve guardrail (`<= 2.0%`), confidence calibration buckets, and 100% prompt-injection block rate.
4. **Stage D — Multi-Model Routing & AI Unit Economics:** Compares Small/Decision-Only vs. Frontier-Only vs. Confidence-Routed Hybrid vs. Manual Baseline using **All-In Cost per Successful Outcome** (LLM + infra + escalated human review + overturn rework).
5. **Stage E — Regulated-Industry Governance:** Deterministic pre-LLM PII redaction (SSN, cards, emails, phone numbers, member IDs), prompt-injection shield, immutable decision audit log, and a 1-page Responsible Deployment Note.

## Zero-Spend Demo Mode + Optional Live Dual-Model API Mode

- **Out of the box (`$0`):** Runs completely deterministically with zero API keys required so recruiters and interviewers can click through every flow freely.
- **Live Dual-Model Mode (Optional):** Copy `.env.example` to `.env.local` and set `GEMINI_API_KEY` and/or `ANTHROPIC_API_KEY`. Keys stay strictly server-side inside `/api/triage` and PII is always masked before any external model call.

## Local Run & Vercel Deploy

```bash
npm install
npm run dev       # http://localhost:3000
npm run build     # Production build verification
```

Deploy to Vercel (`$0` hobby tier) with zero additional infrastructure required. All data in this app is 100% synthetic for a fictional company (*AegisCare Financial*).
