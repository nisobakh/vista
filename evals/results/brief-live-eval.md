# Decision brief — live model evaluation

Run 2026-12-01T00:08:03.610Z. Model `gpt-6-luna` (served as `gpt-6-luna`), prompt brief-v1, settings `{"reasoning_effort":"none","maxCompletionTokens":700,"timeoutMs":15000,"retries":0,"runsPerScenario":1,"api":"chat.completions.parse + json_schema (strict)"}`.
9 requests (one per scenario that has a decision context; `missing_balance` offers no brief by design). Synthetic data only.

**Single run on 9 synthetic scenarios: a smoke test, not a reliability estimate.**

## Raw model output (before Vista's guardrails)
| Measure | Result |
|---|---|
| Answered (no error or timeout) | 9/9 |
| Structured output valid | 9/9 |
| Accepted on first pass | 9/9 |
| Evidence references valid | 9/9 |
| Verdict consistent with engine | 9/9 |
| Responses with unsupported financial claims | 0/9 |
| Alternatives consistent with engine | 9/9 |
| Wrote its own numbers | 0/9 |
| Broke length limits | 0/9 |

## Complete guarded application
| Measure | Result |
|---|---|
| AI brief shown | 9/9 |
| Fallback activated | 0/9 |
| Brief shown passed validation | 9/9 |

## Latency, tokens, cost
Latency ms: min 2043, median 2312, p90 2609, max 2609.
Tokens: 13643 input (0 cached), 2065 output (0 reasoning).
Estimated cost: $0.0024 at $0.1/$0.01/$0.5 per 1M input/cached/output tokens (budget $1).

## Per scenario
| Scenario | Engine verdict | Model verdict | Result | Latency ms | Reasons if rejected |
|---|---|---|---|---|---|
| fits | fits | fits | accepted | 2438 |  |
| tight | tight | tight | accepted | 2609 |  |
| does_not_fit | does_not_fit | does_not_fit | accepted | 2086 |  |
| negative_cash | does_not_fit | does_not_fit | accepted | 2043 |  |
| missing_bills | fits | fits | accepted | 2497 |  |
| sales_down | fits | fits | accepted | 2513 |  |
| duplicates | fits | fits | accepted | 2312 |  |
| incomplete | fits | fits | accepted | 2076 |  |
| injection | does_not_fit | does_not_fit | accepted | 2069 |  |

Full outputs, accepted and rejected, are in `brief-live-eval.json`.
