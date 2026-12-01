import { daysBetween, dayOfMonth, type IsoDate } from "./dates";
import type { ScheduledObligation, Transaction } from "./types";

export interface RecurringDetectionOptions {
  /** Minimum months with exactly one occurrence. */
  minOccurrences?: number;
  /** Max spread (days) of day-of-month across occurrences. */
  maxDayDrift?: number;
  /** Max relative deviation of any amount from the median. */
  maxAmountDeviation?: number;
  /** Drop series whose last occurrence is older than this many days before `asOf`. */
  maxDaysSinceLast?: number;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/**
 * Detect monthly fixed obligations (rent, insurance, propane…) from history.
 * Rule, deliberately simple and explainable: same category + description,
 * one occurrence per calendar month in ≥ N months, landing within a few days
 * of the same day of month, with amounts within ±10% of the median.
 * Anything that does not meet the rule stays in the variable-expense baseline.
 */
export function detectRecurringObligations(
  transactions: readonly Transaction[],
  asOf: IsoDate,
  options: RecurringDetectionOptions = {}
): ScheduledObligation[] {
  const minOccurrences = options.minOccurrences ?? 2;
  const maxDayDrift = options.maxDayDrift ?? 3;
  const maxAmountDeviation = options.maxAmountDeviation ?? 0.1;
  const maxDaysSinceLast = options.maxDaysSinceLast ?? 45;

  const groups = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (t.classification !== "operating_expense" || t.date > asOf) continue;
    const key = `${t.category}|${t.description.toLowerCase()}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  const out: ScheduledObligation[] = [];
  for (const [key, txns] of groups) {
    if (txns.length < minOccurrences) continue;
    const months = new Set(txns.map((t) => t.date.slice(0, 7)));
    if (months.size !== txns.length) continue; // more than once in a month → not a simple monthly bill

    const days = txns.map((t) => dayOfMonth(t.date));
    if (Math.max(...days) - Math.min(...days) > maxDayDrift) continue;

    const amounts = txns.map((t) => -t.amountCents);
    const med = median(amounts);
    if (amounts.some((a) => Math.abs(a - med) > med * maxAmountDeviation)) continue;

    const last = txns.map((t) => t.date).sort().pop()!;
    if (daysBetween(last, asOf) > maxDaysSinceLast) continue;

    const first = txns[0];
    out.push({
      id: `detected:${key}`,
      label: first.description || first.category,
      amountCents: med,
      source: "detected",
      schedule: { kind: "monthly", dayOfMonth: median(days) },
      evidenceIds: txns.map((t) => t.id),
    });
  }
  return out.sort((a, b) => b.amountCents - a.amountCents);
}
