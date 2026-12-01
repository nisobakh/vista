# Vista — project instructions

Vista is a financial decision-support tool for small merchants (food trucks first). Core question:
**"Can I afford to make this business decision without putting my upcoming financial obligations at risk?"**

Read `BUILD_PLAN.md` for phase status and next tasks, `docs/financial-methodology.md` before touching any money logic, and `DESIGN.md` before touching UI.

## Stack
Next.js 16.4.6 (App Router, Turbopack), React 19, TypeScript (strict, build fails on type errors), Tailwind 3 + shadcn/ui (Radix), Recharts (the only chart library), Zod 4, PapaParse, Vercel. Tests: Vitest 3 + fast-check; Playwright (driving the locally installed Chrome) for rendered checks. Node 20.10 locally (this is why Vitest is pinned to 3.x). The OpenAI SDK (6.21) powers the optional decision brief (`/api/brief`, off unless `VISTA_LIVE_AI=on`); `/api/analyze` stays disabled (410).

## Architecture
- `lib/finance/`: the engine (pure). Ingest → ledger summary → settlement → recurring bills → baseline → projection → decisions and alternatives.
- `lib/workspace/model.ts`: one pure function from (analysis + user inputs) to everything the workspace renders. The UI does no math.
- `components/workspace/`: the decision workspace (position statement, bills, decision simulator with `CashTimeline`, evidence sheet, data check, transactions).
- `lib/brief/`: decision brief (context → model → validator → fallback). The model writes `{{metric}}` placeholders, never numbers.
- `app/dashboard`: loads the sample (`?demo=true`) or the user's upload from `sessionStorage` and renders the workspace. Uploaded data never leaves the browser.

## Commands
- `npm run dev` / `npm run build`
- `npm run typecheck`
- `npm test` — must pass before any commit
- `npm run eval:sample` — regenerates `evals/results/sample-ledger-report.{json,md}`; commit changes to these files when engine behaviour changes
- `npm run eval:brief` — mocked validator/fallback eval; `-- --live --yes` makes real model calls (ask the user first; at most 10)
- `npm run verify:ui` — with the app running on :3100, checks rendered screens (engine/page consistency, keyboard, overflow, console errors, upload errors) and writes `screenshots/phase2/`

## Non-negotiable rules
- **Code calculates, AI explains.** No LLM output may be the source of a financial number. Financial logic lives in `lib/finance/` as pure, deterministic functions with tests.
- **Integer cents** for all money math. Parse amounts with `parseAmountToCents`; never `parseFloat` money.
- **Payouts are transfers**, not income (merchant cash basis). Never sum all rows of a ledger.
- **The starting balance is settled bank cash.** Undeposited card sales are never spendable until their expected deposit date.
- **Never drop rows silently.** Identical rows are kept and flagged; excluding them is the merchant's choice.
- **No raw transactions to external AI.** Only `BriefContext` (engine metrics and ids) may be sent. Every AI output passes `validateBrief`; otherwise show the rule-based brief, never unvalidated text. Fallbacks are never labelled AI.
- **Live AI stays off in public deployments** until a shared rate limiter or auth exists.
- **Never substitute sample data for a user's upload.** Invalid files are rejected with row-level issues. The sample is used only when explicitly requested (`/dashboard?demo=true`).
- **Label every number** as historical, a user assumption, or a projection. Projections are estimates, never guarantees.
- **Evidence:** figures shown to users should be traceable to transaction ids (`row-<n>`).
- **Tests:** expected values must be derived independently of the implementation (by hand or by a separate script), not copied from engine output.
- **No fabricated metrics,** customer outcomes or accuracy claims. The sample data is synthetic; say so wherever backtest results appear.

## Design direction (see DESIGN.md)
- Design guidance comes from Impeccable (`.claude/skills/impeccable`, Apache-2.0), installed at project scope without its hook. Its engine binary is not run; read `reference/craft-floor.md` and `reference/mode-operate.md` directly.
- Quality references: Mercury, Linear, Ramp, Stripe, Attio, Copilot Money (reference only). Keep Vista's identity: Geist, cool-neutral/white surfaces, ink shell (`#0D1321`), one chartreuse accent (`#D4F04A`), red only for real risk; and the merchant-research story. The beige/serif direction was retired on 2026-12-01.
- Avoid beige editorial styling, serif headings, generic card grids, heavy rounding, purple gradients, decorative AI chat, gratuitous icons and vanity metrics.
- Reuse shadcn components and `components/ui/chart.tsx` (Recharts). No second chart library. Check the licence of any 21st.dev/Tremor component before copying it. Midday is AGPL: reference only, don't copy its code.

## Guardrails
- Don't deploy, start paid services or expose `OPENAI_API_KEY` (`.env.local`, gitignored) without explicit approval.
- Preserve uncommitted user work; no destructive git operations.
- Keep the brief prompt's guardrails (`lib/brief/prompt.ts`): no tax, legal, investment or loan advice, and no jargon. Bump `PROMPT_VERSION` when the prompt changes.
