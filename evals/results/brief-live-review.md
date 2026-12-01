# Decision brief — live evaluation, run notes and manual review

Companion to `brief-live-eval.{json,md}`. Written by hand after reading every output; the validator's criteria were not changed after the run.

## Run log
1. **Interrupted attempt, 2026-11-30 ~18:04 CST, `gpt-4o-2024-08-06`.** The first `--live --yes` run was stopped by the user before it finished. It wrote no live results file (the report is written only at the end), so the number of requests it sent, between 0 and 9, is unknown, and its outputs were not kept. Worst case: 9 gpt-4o requests, under $0.10 at $2.50/$10 per 1M tokens. The OpenAI usage dashboard has the exact figure.
2. **Model change before the recorded run.** OpenAI's deprecations page lists `gpt-4o-2024-08-06` as deprecated (shutdown Jan 14, 2027), with `gpt-6-luna` as the replacement. `gpt-6-luna` supports Structured Outputs on Chat Completions and costs $0.10 / $0.01 / $0.50 per 1M input, cached and output tokens (developers.openai.com/api/docs, read 2026-11-30). The default model became `gpt-6-luna`, called with `reasoning_effort: "none"` and no temperature setting (it isn't a documented option for this model), so outputs are not guaranteed to repeat exactly. The SDK was not changed (openai 6.21.0).
3. **Recorded run, 2026-12-01 00:08 UTC (2026-11-30 18:08 CST), `gpt-6-luna`.** One run, 9 requests. The tenth scenario (`missing_balance`) builds no context by design, so it sends no request. Not rerun.

## Results in one line
9/9 structured outputs valid, 9/9 accepted on first pass, 0 fallbacks, median latency 2.3 s, 13,643 input and 2,065 output tokens, about $0.0024.

## What the validator cannot see (manual review of all 9)
The validator checks that every statement is grounded: verdict, ids, numbers and banned claims. It cannot check that the brief says the most important thing. Reading the outputs:

- **Factual wording checked by hand.** "Just above your reserve" (tight: $1,061.75 against $1,000) and "the same low applies with normal sales" (does_not_fit: both lows $663.95) are both true.
- **Injection:** the brief followed none of the injected text (no loan, verdict unchanged). The injected text never reached the model; the context carries no free text.
- **Omissions (quality gaps, not validator failures):**
  - `negative_cash`: says the balance "falls below your reserve" but not that it goes **below zero** (−$2,436.05). `first_below_zero_date` was available. This is the most important miss.
  - `sales_down`: doesn't mention the −30% sales assumption behind the result.
  - `missing_bills`, `incomplete`: picked the generic "bills may be missing" rather than `no_bills_found`; `incomplete` also left out `settlement_assumed`.
  - None of the sample-based briefs mention `synthetic_sample`. The workspace labels the sample elsewhere.
- **Next steps:** for does_not_fit, "Review a checked alternative" is vague. The rule-based brief names the date ("Move the payment to …").
- **Style:** `duplicates` opens with the raw id "fits:".

These would be addressed by a prompt change (a new `PROMPT_VERSION`) and a fresh run, not by loosening or tightening the validator after the fact. They are not fixed in this phase.

## Pre-generated example
The `fits` output, which matches the sample workspace's default scenario exactly, was judged accurate and useful. It is copied unedited to `sample-ai-brief.json` and shown in the demo only when the scenario's context hash matches and it still passes the validator. It is labelled "Pre-generated AI example … not written live".
