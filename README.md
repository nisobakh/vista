# Vista

**Know what you can afford before you spend.**

Vista is a cash-planning tool for food trucks and other independent merchants. It answers one question:

> Can I make this business decision without putting my upcoming bills and my cash reserve at risk?

You upload a transaction file, enter your settled bank balance, and try a purchase (a used fryer, a trailer deposit, paying yourself). Vista projects the next 30 days of cash in the bank with normal and weak sales and says whether the purchase **fits**, is **tight**, or **doesn't fit**. If it doesn't fit, Vista shows the largest amount that fits on that day and the first day the full amount does. Every figure traces back to rows in your file.

**Live:** [vista-cash.vercel.app](https://vista-cash.vercel.app) · [interactive demo](https://vista-cash.vercel.app/dashboard?demo=true) (no sign-up) · [methodology](https://vista-cash.vercel.app/methodology)

![The Vista workspace on the synthetic sample business](docs/screenshots/workspace-desktop.jpg)

More screenshots: [stress scenario](docs/screenshots/stress-scenario-laptop.jpg) · [evidence drawer](docs/screenshots/evidence-drawer.jpg) · [mobile](docs/screenshots/workspace-mobile.jpg) · [landing page](docs/screenshots/landing-desktop.jpg) · [upload](docs/screenshots/upload-laptop.jpg)

---

## Why it exists

Before writing code, I interviewed five food truck owners in Bastrop and Austin, TX, at their trucks, about their last few days of business. Every owner knew their bank balance; none could say confidently whether a big purchase was safe this month. The balance looked like information but left out what mattered: card sales still on their way to the bank, rent due next week, and how much cushion they wanted to keep.

Early versions summarised past spending and failed the same test: the owner still had to interpret them. Vista now looks forward and answers a specific question about a specific decision.

The demo business, **Maria's Tacos, is synthetic** (Nov 11, 2025 – Feb 7, 2026). No results in this repository come from real merchants.

---

## What it does

- **Available to spend today:** the lowest projected balance if sales run weak, minus the reserve you choose, with the arithmetic shown.
- **Decision simulator:** presets or your own amount and date. The verdict, before/after figures, and the options Vista checked ("Try $2,963", "Move it there") update immediately.
- **Cash timeline:** 30 days of projected bank balance, with normal and weak sales, the decision's cost shaded between the before and after lines, the reserve floor, days under the reserve, a $0 line when cash can go negative, bills and the earliest date that fits. Click a day to move the payment there.
- **Assumptions always visible:** the bank balance source, the sales basis or your what-if, card sales in transit, the deposit delay and the bills found.
- **Evidence:** "How this is calculated" breaks every figure into lines with row numbers (`row-12`) from your file.
- **Data check:** row-level validation; identical rows are kept and flagged (excluding them is your choice); payouts are reconciled against sales minus fees.
- **Plain-language explanation:** a rule-based brief by default. An optional AI-written one is constrained by the safeguards below.

Uploaded files are processed in the browser and kept only in that tab's `sessionStorage`. They're never sent to a server or an AI service.

---

## Financial methodology (short version)

Full detail: [`docs/financial-methodology.md`](docs/financial-methodology.md) and the in-app `/methodology` page.

- **Integer cents** throughout; amounts are parsed straight into cents, never `parseFloat`.
- **Merchant cash basis:** a payout moves money already earned into the bank, so it's a transfer, not income. The first version counted both and overstated net cash on the sample by about $35,800 ($52,525 vs $16,750).
- **Settled bank cash:** Vista matches payouts to daily sales minus fees (76/76 on the sample) and infers the deposit delay that covers at least 3 in 4 sale days (2 days on the sample). Card sales not yet deposited count only on their expected date; deposits more than 2 days overdue aren't counted.
- **Projection:** each weekday's average over the last 8 weeks. "Weak sales" uses each weekday's lower of the average and its 25th percentile. It's one plausible bad month, not a probability, so it's never drawn as a confidence band.
- **Bills:** monthly obligations detected from the history (same description, monthly, similar amount) plus any you add.
- **Verdict:** *fits* if the balance stays at or above the reserve every day even with weak sales; *tight* if only with normal sales; *doesn't fit* otherwise.

---

## AI safeguards

**Code calculates, AI explains.** No financial number shown to a merchant comes from a language model.

- The model receives only a small, strict context of engine figures and ids. It gets no transactions, descriptions, file names or business names, so text in an uploaded file can't reach it.
- The model writes `{{metric}}` placeholders, never digits, `$` or `%`; Vista fills them from the engine.
- A deterministic validator rejects the whole brief if it:
  - changes the verdict;
  - cites evidence, data limitations or alternatives the engine didn't provide;
  - writes its own numbers;
  - claims certainty or a guarantee, or states a forecast as fact;
  - mentions loans, credit, investing, tax or legal matters.
- On any failure, timeout or refusal, Vista shows the rule-based brief instead, labelled "Rule-based … Not AI".
- **Live AI is off by default** (`VISTA_LIVE_AI` must be `on` and a server-side key set). The rate limiter is per instance and in memory, so live AI stays off in public deployments until a shared limiter or sign-in exists.
- The sample's default scenario shows one **pre-generated AI example**. It is labelled as such, copied unedited from the live evaluation, and shown only when the scenario matches exactly and it still passes the validator.

---

## Evaluation results (actual)

| What | Result | Caveat |
|---|---|---|
| Unit and property tests (`npm test`) | 163 passed | Expected values are derived by hand or by an independent Python script, not copied from engine output |
| Forecast backtest (`npm run eval:sample`) | Weekly sales error 4.12%; actual sales met or beat the weak-sales case in 4/4 weeks | One 28-day holdout on **synthetic** data: shows the method runs as designed, not real-world accuracy |
| Validator, mocked (`npm run eval:brief`) | 25/25 hand-written good and bad outputs accepted or rejected as intended | Tests the guardrails, not a model |
| Live model check (`gpt-6-luna`, once, 2026-11-30) | 9/9 briefs passed on the first try, 0 fallbacks, median 2.3 s, about $0.0024 | Nine synthetic scenarios, a single run: a smoke test, not a reliability estimate. A manual review found omissions the validator can't catch (for example, one brief didn't say cash would go below zero). See `evals/results/brief-live-review.md` |
| Rendered checks (`npm run verify:ui`) | 29/29 | Headless Chrome against the local app |

---

## Architecture

```
app/
  page.tsx                landing page (figures computed from the sample at build time)
  onboard/page.tsx        CSV upload and format guide
  dashboard/page.tsx      loads the sample (?demo=true) or the upload from sessionStorage
  methodology/page.tsx    methodology; reads figures from evals/results/*.json
  api/brief/route.ts      optional AI brief (off by default)
  api/analyze/route.ts    legacy raw-CSV AI endpoint, permanently disabled (410)
lib/finance/              the engine (pure): ingest → ledger → settlement → recurring bills → baseline → projection → decisions
lib/workspace/            one pure function from (analysis + inputs) to everything the workspace renders
lib/brief/                brief context, prompt, validator, rule-based fallback, generation
components/workspace/     the decision workspace (position, simulator, cash timeline, evidence sheet, bills, data check, transactions)
components/site/          shared header and footer for the public pages
scripts/                  evals, rendered checks, release screenshots, landing-page product images
evals/results/            committed evaluation outputs
```

**Stack:** Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind 3, shadcn/ui on Radix, Recharts, Zod 4, PapaParse, OpenAI SDK (optional brief). Tests use Vitest 3 and fast-check; rendered checks use Playwright with the locally installed Chrome.

---

## Run it locally

Node 20.10 or later; Chrome is needed for the Playwright scripts.

```bash
npm install
```

```bash
npm run dev -- -p 3100
```

Then open http://localhost:3100. The demo is at http://localhost:3100/dashboard?demo=true.

Checks:

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run build
```

```bash
npm run verify:ui
```

`verify:ui` and `scripts/release-shots.ts` need the app running on port 3100.

**Optional live AI (local only).** Create `.env.local` (it's gitignored) with:

```
OPENAI_API_KEY=your_key_here
VISTA_LIVE_AI=on
```

Without these, Vista works fully with the rule-based explanation.

---

## Known limitations

- Raw Square, Toast and bank exports aren't read directly; files need the documented `date, amount, type[, category, description]` columns.
- One constant deposit delay; weekend batching, seasonality, holidays and weather aren't modelled.
- The bank balance is entered by the merchant; costs paid outside the file must be added as bills.
- The validator's wording checks use fixed patterns and can miss a cleverly rephrased claim (figures, ids and verdicts are checked exactly).
- `npm audit --omit=dev` reports no vulnerabilities. Dev-tool advisories (Vitest 3) need Node ≥ 22.12 to clear.
- There's no ESLint setup yet (Next 16 removed `next lint`); `npm run typecheck` is the static check.

---

## How this was built, and credits

- **AI-assisted development.** Built with Claude Code (Anthropic) as a pair programmer, under rules in [`CLAUDE.md`](CLAUDE.md): financial logic in pure, tested functions; no model output as a source of numbers; tests with independently derived expectations. Product decisions, merchant interviews and review are mine.
- **Design guidance:** [Impeccable](https://github.com/pbakaus/impeccable) (Apache-2.0), used as written guidance in `.claude/skills/impeccable`; its engine binary wasn't run. The visual references were Mercury, Linear, Ramp, Stripe, Attio and Copilot Money; no code or assets were copied.
- **Components:** [shadcn/ui](https://ui.shadcn.com) (MIT) on [Radix UI](https://www.radix-ui.com) (MIT), [Recharts](https://recharts.org) (MIT), [lucide](https://lucide.dev) icons (ISC), and Geist and Geist Mono (SIL OFL) via `next/font`.
- **Data:** the Maria's Tacos ledger is synthetic.

Vista is a planning aid, not financial, tax or lending advice.
