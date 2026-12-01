# Vista financial methodology

Code: `lib/finance/`. Tests: `lib/finance/__tests__/`. Evaluation: `npm run eval:sample` → `evals/results/`.

## Principles
- **Code calculates, AI explains.** Every number shown to a merchant comes from deterministic TypeScript in `lib/finance`. An LLM may describe those numbers but never produces them.
- **Integer cents.** Amounts are parsed from text straight into integer cents (`parseAmountToCents`); no floating-point dollars anywhere in the engine.
- **Three kinds of numbers, always labelled:** *historical* (computed from the file), *assumptions* (entered by the user: starting balance, reserve, adjustments, manual bills), and *projections* (baseline × assumptions). Projections are estimates, never guarantees.
- **Traceability.** Every transaction has an id `row-<n>` (its record number in the uploaded file, header = 1). Summaries, detected bills and baseline figures carry the ids they were computed from.

## Accounting basis: merchant cash basis
| Row | Classification | Counted in cash flow? |
|---|---|---|
| `sale` | revenue (gross, when the sale happens) | yes, + |
| `refund` | refund | yes, − |
| `expense` with a fee category, or `fee` | processing fee | yes, − |
| other `expense` | operating expense | yes, − |
| `payout`, `transfer`, or category `bank_deposit` / `transfer` / `owner_transfer` | transfer | **no** |

**Why payouts are transfers.** A payout moves money the merchant already earned from the card processor to their bank. In the sample ledger, payouts reconcile exactly to *sale − fee* (single or batched days); the remaining $677.34 is the last day's sale, not yet deposited. Counting both the sale and the payout counts the same revenue twice, and because the payout is already net of the fee, it also deducts the fee twice. The pre-Phase-1 code summed every row and reported a 90-day net of **$52,525.19**; the correct figure is **$16,749.67**.

We keep **sales recognition** (history, summaries) separate from **bank settlement** (the projection):

- **History** recognises revenue at the sale. Payouts are transfers.
- **Projection** works in settled bank cash. The starting balance the user enters is **settled bank cash only**. Card sales that haven't been deposited are *not* spendable and are added on the day they're expected to land.
- **Settlement delay** (`analyzeSettlement`): payouts are matched to the oldest unpaid days of (sales − fees), first in first out, with exact cents. Payouts on the same date are matched as one group, and a group may cover several sale days (weekend batching). On the sample, 76 of 76 payouts match; 47 sale days settled in 1 day and 29 in 2. Vista uses the **smallest delay covering at least 75% of sale days (2 days)**, which is conservative: later deposits mean less cash early.
- **In transit:** sales not yet paid out at the end of the file whose expected deposit is at most 2 days overdue ($677.34 on the sample, expected Feb 9). Older unpaid sales are reported as **overdue** and *not* counted: the deposit may be missing from the file.
- If the file has no payouts, or fewer than 90% reconcile, the delay is an **assumption of 2 days**, nothing is counted as in transit, and the UI says so.
- Projected sales (minus fees) land `delay` days after the sale. Refunds on those sales move on the same delay, which keeps "more sales never means less cash on any day" true (property-tested). Sales in the last `delay` days of the horizon are reported as `inTransitAtEndCents`, outside the ending balance.

`reconcilePayouts` checks this assumption on every file and reports when payouts don't match sales net of fees.

## Validation (`ingestTransactions`)
- Comma, tab, semicolon or pipe delimiters (PapaParse auto-detect); quoted fields, BOM, CRLF.
- Required columns: `date`, `amount`, `type`. Optional: `category`, `description`. Header names are case-insensitive, with a few aliases.
- Dates: `YYYY-MM-DD` or US `M/D/YYYY`; impossible dates are rejected.
- Amounts: up to 2 decimals; `$`, thousands separators and `(5.00)` negatives are accepted.
- Signs: sales must be positive; refunds, fees and expenses negative. A wrong sign is an error, not silently flipped.
- **Identical rows** (same date, amount, type, category, description) are **kept and flagged** (`duplicateOfRow`), because two identical produce runs on one day can be real. The workspace shows them under "Flagged", and the merchant can choose to leave them out (`duplicatePolicy: "exclude"`). Nothing is dropped silently.
- Limits: 2 MB, 20,000 rows. More than 10% invalid rows, a missing column, or no usable rows rejects the file.
- An invalid upload is **never** replaced with sample data (API returns 422 with the issues).

## Baseline (`buildBaseline`)
Lookback: the most recent 56 days (8 weeks) of data, or all of it if shorter.
- **Sales:** mean gross sales per weekday. Days with no sales count as $0, which captures closed days (the sample truck is closed Mondays).
- **Downside sales:** per weekday, the lower of the 25th percentile and the mean ("a weak but normal week"). This is data-derived, not an arbitrary haircut.
- **Refunds and fees:** the window's share of gross sales, applied to projected sales.
- **Variable expenses:** operating expenses that are not detected recurring bills, spread evenly per day. Fractional cents are distributed exactly over the horizon.

## Scheduled obligations
- **Detected** (`detectRecurringObligations`): same category + description, at most once per calendar month in ≥ 2 months, within 3 days of the same day of month, amounts within ±10% of the median, last seen ≤ 45 days ago. Amount = median. A bill due on the 31st lands on the last day of shorter months.
- **Manual:** the user adds bills Square doesn't see (payroll, loan payments, rent paid from another account). **Square exports do not capture every operating expense**; without manual bills, projections overstate cash.
- If a manual bill duplicates a detected one, the caller should drop the detected one (not automatic yet).

## Projection (`projectCashFlow`)
Daily for 30 days (configurable 1–366), starting the day after the last transaction:
`net(d) = deposits(d) − refunds(d) − variable expenses − scheduled bills − purchases`, where `deposits(d)` = (sales − fees) from `d − delay` plus in-transit deposits expected on `d`; `balance(d) = balance(d−1) + net(d)`.
User adjustments: sales ±%, variable expenses ±%, one-off purchases. Reports the lowest balance (including the starting balance), the first date below zero and the first date below the reserve. All flows on a day are netted, so intra-day timing is ignored.

## Decisions
- **Available to spend** (`estimateAvailableToSpend`) = max(0, lowest projected balance − reserve). A purchase made today lowers every later balance by the same amount, so this is the largest amount that keeps the whole path above the reserve. Upcoming bills are already in the path. The headline figure uses the **downside** case.
- **Alternatives** (`purchaseAlternatives`): the largest amount that still fits on the chosen date = (lowest downside balance from that date on − reserve), provided no earlier day is already below the reserve; and the earliest date in the horizon on which the full amount fits. Both are property-tested at the one-cent boundary.
- **Purchase check** (`evaluatePurchase`): *fits* (stays above reserve even in the downside case), *tight* (only with normal sales), *does not fit* (fails even with normal sales).

## AI decision brief (Phase 3)
- **Role:** explain a decision the engine has already judged. The engine owns every number, the verdict and the alternatives.
- **Data sent** (`lib/brief/context.ts`): engine metrics (amounts, dates, day counts), evidence ids, limitation ids and alternative ids. Never transactions, descriptions, categories, file or business names, or the owner's decision label. The server re-validates this with a strict Zod schema (`BriefContextSchema`) that rejects any extra field.
- **Model:** OpenAI `gpt-6-luna` (default; override with `VISTA_AI_MODEL`) through the installed `openai` SDK 6.21 (`chat.completions.parse` with `zodResponseFormat`, strict JSON schema), `reasoning_effort: "none"`, 700 output tokens max, 15 s timeout, no retries. gpt-6 models don't document a temperature setting, so outputs may vary between runs. Older chat models such as the deprecated `gpt-4o-2024-08-06`, used during development, run at temperature 0. Prompt version `brief-v1` (`lib/brief/prompt.ts`).
- **No model-written numbers:** the model writes `{{metric_id}}` placeholders, which the UI fills from the engine. Digits, `$` and `%` outside placeholders reject the brief.
- **Validator** (`lib/brief/validate.ts`) rejects the whole brief on: schema mismatch; a verdict different from the engine's; unknown metric, evidence, limitation or alternative ids; considerations without evidence; text that contradicts the verdict; claims of guarantee or certainty; forecasts stated as fact; debt, investing, tax or legal advice; oversize text. It runs on the server and again in the browser.
- **Fallback** (`lib/brief/fallback.ts`): a template brief with the same shape, labelled "Written by Vista's rules … Not AI". Used when live AI is off (the default), times out, fails, is rate-limited or is rejected. Property-tested to always pass the validator.
- **Controls:** live mode requires `VISTA_LIVE_AI=on` plus a server-side key; generation only on an explicit click; 16 KB payload cap; 20 requests per IP per hour per server instance (not sufficient for serverless, so live stays off in public deployments). Briefs carry a hash of their context, and one written for different numbers is hidden.
- **Evaluation:** `npm run eval:brief` runs 25 hand-written good and bad outputs through the validator and checks the fallback on 10 scenarios (mocked: tests the guardrails, not a model). `npm run eval:brief -- --live --yes` runs at most 10 real requests, with a $1 budget check, and records every output, accepted or rejected.
- **Live result (2026-11-30, `gpt-6-luna`, one run, 9 synthetic scenarios):** 9/9 structured outputs valid and accepted on first pass; verdicts, evidence and alternatives were consistent with the engine; no unsupported claims; 0 fallbacks. Median latency was 2.3 s, with 13,643 input and 2,065 output tokens (about $0.0024). This is a smoke test, not a reliability estimate. A manual review (`evals/results/brief-live-review.md`) found omissions the validator can't detect. The most serious is that a brief whose balance goes below zero only says it "falls below your reserve". An earlier gpt-4o attempt was interrupted and is documented there.
- **Pre-generated example:** the accepted brief for the sample's default scenario is kept, unedited, in `evals/results/sample-ai-brief.json`. The demo shows it only when the scenario matches exactly and it still passes the validator. It is labelled as a pre-generated AI example, not live output.
- **Known gap:** wording checks are fixed patterns and can miss paraphrases. Figures, ids and verdicts are checked exactly.

## Known limitations
- Settlement is modelled as one constant delay; weekend batching isn't modelled day by day. No Monte Carlo or statistical intervals. The downside is a single scenario, not a probability.
- Seasonality beyond weekday patterns (holidays, festivals, weather) is not modelled.
- Real Square exports use different column names (e.g. `Gross Sales`, `Net Total`) and contain sales only. A column mapper is still needed (see BUILD_PLAN.md).
- Backtest results in `evals/results/` come from **synthetic** sample data and a single holdout. They show the engine works as designed, not that it is accurate on real merchants.
