# Vista build plan

Locked direction: help merchants answer *"Can I afford this decision without putting upcoming obligations at risk?"*. See `CLAUDE.md` for rules and `docs/financial-methodology.md` for the math.

Target capabilities: data integrity and validation · available-to-spend · interactive 30-day forecast · stress tests and purchase simulation · explainable AI recommendations with traceable evidence · transparent methodology and reproducible evals · instant sample demo.

## Quality gates (every phase)
- [ ] `npm run typecheck` clean (build no longer ignores TS errors)
- [ ] `npm test` all green
- [ ] `npm run build` succeeds
- [ ] `npm run eval:sample` re-run; diffs in `evals/results/` explained
- [ ] No number shown to users that isn't produced by `lib/finance`
- [ ] User uploads never replaced by sample data

## Phase 0 — Audit ✅ (2026-11-30)
Found: sale/payout double counting, duplicate fee deductions, tab-only parser, LLM-invented forecast numbers, hardcoded demo numbers, no tests, `ignoreBuildErrors`.

## Phase 1 — Financial foundation ✅ (2026-11-30, uncommitted)
- [x] Preserved the uncommitted upload work (onboarding step 5, `csvData` API input, demo banner)
- [x] Fixed the calendar TS error (react-day-picker v9 `Chevron`); removed `ignoreBuildErrors`
- [x] `lib/finance/ingest.ts`: PapaParse + Zod; CSV/TSV; header, date, amount, type and sign checks; duplicates; transfers; 2 MB / 20k rows / 10%-invalid limits
- [x] `lib/finance/ledger.ts`: merchant cash basis; payouts as transfers; summaries with evidence ids; payout reconciliation
- [x] `lib/finance/recurring.ts`: monthly bill detection
- [x] `lib/finance/forecast.ts`: weekday baseline, downside case, daily 30-day projection, adjustments, purchases, minimum balance, available-to-spend, purchase verdicts
- [x] API and onboarding: validate uploads, 413/422/400 errors, no silent sample fallback; "Try Again" retries the user's file
- [x] `lib/maria-transactions.ts` now wraps the engine → summary bar and widget show corrected numbers
- [x] Vitest + fast-check: 91 tests (hand-computed fixture, independent Python reference values, 10 property-based invariants)
- [x] `scripts/eval-sample.ts` → `evals/results/sample-ledger-report.{json,md}` (before/after, backtest on synthetic data)
- [x] `docs/financial-methodology.md`, `CLAUDE.md`, this file

Sample results: 90-day net $52,525.19 → **$16,749.67**; last-7-day net +$2,937.59 → **+$58.44**; a comma-separated copy of the file parsed 0 rows before, 296 now. Backtest (synthetic, one 28-day holdout): weekly sales MAPE 4.12%; 4/4 weeks at or above the downside case.

## Phase 2 — Decision workspace ✅ (2026-11-30, uncommitted)
- [x] Security: verified 42 GitHub advisories (4 critical) on next@16.1.6; upgraded to 16.4.6 (0 advisories in the GitHub Advisory DB at time of check)
- [x] Settlement: `lib/finance/settlement.ts` matches payouts to sales − fees (76/76 on the sample), infers a 2-day delay, counts $677.34 in transit and doesn't treat it as spendable; overdue sales aren't counted; the starting balance is settled bank cash
- [x] Refunds settle with their sales (fixes a non-monotonic case found in the browser); invariants property-tested with delays 0–4
- [x] Identical rows kept and flagged instead of dropped; merchant can exclude them
- [x] `purchaseAlternatives`: max fitting amount and earliest fitting date
- [x] Retired: LLM forecast UI, `/api/analyze` raw-CSV processing (now 410), hardcoded `DEMO_DATA`, transaction table, summary bar, seller header; `/widget` rebuilt on the engine
- [x] Workspace: position statement with editable bank balance and reserve; bills (detected toggles + manual bills); decision simulator (4 examples covering fits/tight/doesn't fit, amount, date, click-to-date on chart, sales and cost conditions); before/after; alternatives with working actions; evidence sheet (numbers, bills with source rows, sales pattern, deposits, limits, daily table); data check; real transactions with filters
- [x] Upload flow: deep link, honest format description, downloadable example CSV, privacy note, error state; no projection until a bank balance is entered
- [x] DESIGN.md; Instrument Sans + Newsreader; warm palette tokens mapped onto shadcn
- [x] Tests: 121 (workspace model ↔ engine consistency, preset verdicts, settlement reference values from an independent Python script)
- [x] `npm run verify:ui`: 15/15 rendered checks; screenshots in `screenshots/phase2/`

### Phase 2 follow-ups (not done)
- [ ] Onboarding steps 1–4 and the landing page still use the pre-Phase-2 styling (eyebrow "VISTA", rounded cards, emerald); restyle to DESIGN.md
- [ ] A column mapper for real Square/bank exports
- [ ] Persist workspace inputs (bank balance, reserve, manual bills) across reloads (currently in memory only)
- [ ] Recurring manual bills (only one-off manual bills today)
- [x] Onboarding answers (business type, worry) were collected but unused: questionnaire removed (2026-12-01)
- [ ] `tight` is rare on the low-variance synthetic sample; a second sample business with volatile sales would show the downside case better

## Phase 3 — Grounded decision brief ✅ (2026-11-30, uncommitted)
- [x] `lib/brief/`: minimal context builder (no transaction text), strict context schema, model output schema, deterministic validator, rule-based fallback, prompt `brief-v1`, `generateBrief` (OpenAI SDK 6.21, `zodResponseFormat`, temperature 0, 15 s timeout)
- [x] `/api/brief`: off unless `VISTA_LIVE_AI=on` + key; 16 KB cap; strict schema; per-instance rate limit; server-side validation; never returns provider error text
- [x] Workspace "In plain words" section under the verdict: rule-based by default (labelled "Not AI"), optional "Ask AI" only when live, evidence links into the evidence sheet, "Apply it" wired to engine alternatives, stale briefs hidden
- [x] `/methodology` page; figures are read from `evals/results/*.json`
- [x] Tests: 161 (40 new). Mocked eval 25/25 (`evals/results/brief-mock-eval.md`). Browser 27/27, including the AI path with a mocked endpoint
- [x] Live model evaluation (2026-11-30): `gpt-6-luna` replaced the deprecated gpt-4o snapshot. 9 requests, 9/9 valid and accepted, 0 fallbacks, ~$0.0024. Single run on synthetic data, so a smoke test. See `evals/results/brief-live-{eval,review}.md`. An interrupted gpt-4o attempt is logged there.
- [x] Pre-generated AI brief for the sample default (`evals/results/sample-ai-brief.json`), labelled "not written live", shown only on an exact context match
- [ ] Prompt quality gaps from manual review: mention below-zero cash, the user's sales what-if, and the most specific data limitation; concrete next step. Needs a new PROMPT_VERSION and a fresh run (not in scope now)
- [ ] Shared rate limiter (e.g. KV) or auth before enabling live AI publicly

## Phase 3.5 — Visual redesign and release preparation ✅ (2026-12-01, uncommitted)
- [x] New identity: Geist, cool neutral and white, ink shell, chartreuse accent; no serif or beige anywhere (DESIGN.md)
- [x] Workspace: app shell with Plan / Bills / Transactions / Data check tabs; dominant available-to-spend figure with editable arithmetic; chart beside the simulator; decision-cost wedge, under-reserve fill, $0 line, direct labels; assumptions line; sample history period in the header
- [x] Landing page rebuilt around a real product screenshot, with engine-computed sample figures; upload reduced to one step with format, balance, bills, privacy and limitations
- [x] Red Next.js dev indicator: a hydration warning from a browser extension's attribute on `<html>`. Clean-profile check without suppression showed no application hydration issues; `suppressHydrationWarning` stays on `<html>` only
- [x] Release checks: 163 tests, 29/29 rendered checks, release screenshots at 1440×900, 1280×800 and 390×844 (no console errors, overflow or broken links), type check, build. `npm audit fix` (non-breaking) applied to the lockfile
- [x] README rewritten (purpose, discovery, methodology, AI safeguards, actual results, limitations, credits, setup)

## Phase 4 — Ship
- [ ] Upgrade Node to ≥ 22.12, then Vitest 5 (clears the Vitest/tinypool dev-only advisories)
- [ ] Add ESLint (flat config + eslint-config-next). The broken `next lint` script was removed on 2026-12-01; `npm run typecheck` is the static check until then
- [ ] GitHub Actions: typecheck, test, eval, build
- [x] zod 3.25.76 → 4.6.7 (GHSA-mrhx-c7xc-m3w5). OpenAI SDK 6.21 peer range `^3.25 || ^4.0`; its helper uses the v4 path. Schema behaviour unchanged; `npm audit --omit=dev`: 0 vulnerabilities
- [ ] Decide what to commit from `screenshots/` (~33 MB across phases) and `.claude/skills/impeccable/scripts/` (unused engine)
- [x] Deployed 2026-12-01: `181ce85` to Vercel project `cash-flow-copilot`, production domain vista-cash.vercel.app; preview and production verified (29/29 browser checks on production); live AI off

## Open bugs and limitations
- Real Square/bank exports are rejected with a clear message but aren't supported yet (the onboarding copy now says so).
- `npm audit --omit=dev`: 0 vulnerabilities (2026-12-01). Dev-tool advisories (Vitest 3 / tinypool) need Node ≥ 22.12.
- Settlement delay, seasonality and probabilistic ranges aren't modelled (see the methodology).
- `@tailwindcss/postcss` v4 is an unused dependency; there are two `globals.css` files (left alone: out of Phase 1 scope).
