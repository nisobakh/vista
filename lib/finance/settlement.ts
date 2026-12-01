import { addDays, daysBetween, type IsoDate } from "./dates";
import type { Cents } from "./money";
import type { Transaction } from "./types";

/**
 * Card sales are recognised when they happen, but the money reaches the bank
 * later as a payout. This module infers that delay from the ledger itself and
 * lists sales that were made but not yet deposited at the end of the file.
 */

export interface PendingDeposit {
  saleDate: IsoDate;
  expectedDate: IsoDate;
  /** Sales minus processing fees for that day (what the processor will pay out). */
  amountCents: Cents;
  evidenceIds: string[];
}

export interface SettlementAnalysis {
  /**
   * matched_payouts → delay measured from payouts that reconcile to sales − fees
   * no_payouts      → file has no payouts; delay is an assumption
   * unreconciled    → payouts exist but don't reconcile; delay is an assumption
   */
  method: "matched_payouts" | "no_payouts" | "unreconciled";
  lagDays: number;
  lagIsAssumed: boolean;
  matchedPayouts: number;
  totalPayouts: number;
  /** How many sale days settled after N days, e.g. {1: 64, 2: 12}. */
  lagDistribution: Record<number, number>;
  /** Sales already made but not in the bank at `asOf`. Empty unless method is matched_payouts. */
  pending: PendingDeposit[];
  pendingTotalCents: Cents;
  /**
   * Sales whose deposit should already have arrived (more than OVERDUE_TOLERANCE_DAYS
   * late) but has no payout in the file. Not counted as incoming cash: the
   * deposit may have happened outside the file, or may be missing.
   */
  overdue: PendingDeposit[];
  overdueTotalCents: Cents;
  explanation: string;
}

export const OVERDUE_TOLERANCE_DAYS = 2;

/** Used when the file can't tell us. Card processors typically settle in 1–2 business days; assume the later. */
export const ASSUMED_LAG_DAYS = 2;
const MIN_MATCHED_SHARE = 0.9;

interface Proceeds {
  date: IsoDate;
  amountCents: Cents;
  evidenceIds: string[];
}

/** Smallest lag L such that at least `share` of settled sale days arrived within L days. */
function coveringLag(lags: number[], share: number): number {
  const s = [...lags].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(s.length * share) - 1)];
}

/** Share of sale days the chosen lag must cover. Conservative: later deposits mean less cash early. */
export const LAG_COVERAGE = 0.75;

/**
 * Match payouts to the oldest unpaid days of (sales − fees), first in, first
 * out, requiring an exact cent match. Payouts on the same date are matched as
 * one group (a processor often sends one deposit per sale day), and a group can
 * cover several days (e.g. a weekend paid on Monday).
 */
export function analyzeSettlement(transactions: readonly Transaction[], asOf: IsoDate): SettlementAnalysis {
  const byDate = new Map<IsoDate, Proceeds>();
  for (const t of transactions) {
    if (t.date > asOf) continue;
    if (t.classification !== "revenue" && t.classification !== "processing_fee") continue;
    const p = byDate.get(t.date) ?? { date: t.date, amountCents: 0, evidenceIds: [] };
    p.amountCents += t.amountCents;
    p.evidenceIds.push(t.id);
    byDate.set(t.date, p);
  }
  const queue = [...byDate.values()].filter((p) => p.amountCents > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  const payouts = transactions.filter((t) => t.type === "payout" && t.date <= asOf);
  const groups = new Map<IsoDate, number[]>();
  for (const t of payouts) groups.set(t.date, [...(groups.get(t.date) ?? []), t.amountCents]);
  const payoutDates = [...groups.keys()].sort();

  const lags: number[] = [];
  let matched = 0;
  for (const date of payoutDates) {
    const amounts = groups.get(date)!;
    const target = amounts.reduce((a, b) => a + b, 0);
    let sum = 0;
    let take = 0;
    while (take < queue.length && queue[take].date < date && sum < target) {
      sum += queue[take].amountCents;
      take++;
    }
    if (sum === target && take > 0) {
      for (const p of queue.splice(0, take)) lags.push(daysBetween(p.date, date));
      matched += amounts.length;
    }
  }

  const lagDistribution: Record<number, number> = {};
  for (const l of lags) lagDistribution[l] = (lagDistribution[l] ?? 0) + 1;

  if (payouts.length === 0) {
    return {
      method: "no_payouts",
      lagDays: ASSUMED_LAG_DAYS,
      lagIsAssumed: true,
      matchedPayouts: 0,
      totalPayouts: 0,
      lagDistribution,
      pending: [],
      pendingTotalCents: 0,
      overdue: [],
      overdueTotalCents: 0,
      explanation: `Your file has no payouts, so Vista can't see when card sales reach your bank. It assumes ${ASSUMED_LAG_DAYS} days.`,
    };
  }
  if (matched / payouts.length < MIN_MATCHED_SHARE) {
    return {
      method: "unreconciled",
      lagDays: ASSUMED_LAG_DAYS,
      lagIsAssumed: true,
      matchedPayouts: matched,
      totalPayouts: payouts.length,
      lagDistribution,
      pending: [],
      pendingTotalCents: 0,
      overdue: [],
      overdueTotalCents: 0,
      explanation: `Only ${matched} of ${payouts.length} payouts match your sales minus fees, so deposit timing is uncertain. Vista assumes ${ASSUMED_LAG_DAYS} days and doesn't count any money as in transit.`,
    };
  }

  const lagDays = coveringLag(lags, LAG_COVERAGE);
  const pending: PendingDeposit[] = [];
  const overdue: PendingDeposit[] = [];
  const overdueBefore = addDays(asOf, -OVERDUE_TOLERANCE_DAYS);
  for (const p of queue) {
    const expected = addDays(p.date, lagDays);
    const item = {
      saleDate: p.date,
      expectedDate: expected > asOf ? expected : addDays(asOf, 1),
      amountCents: p.amountCents,
      evidenceIds: p.evidenceIds,
    };
    (expected < overdueBefore ? overdue : pending).push(item);
  }
  return {
    method: "matched_payouts",
    lagDays,
    lagIsAssumed: false,
    matchedPayouts: matched,
    totalPayouts: payouts.length,
    lagDistribution,
    pending,
    pendingTotalCents: pending.reduce((s, p) => s + p.amountCents, 0),
    overdue,
    overdueTotalCents: overdue.reduce((s, p) => s + p.amountCents, 0),
    explanation: `${matched} of ${payouts.length} payouts match your sales minus fees exactly. At least 3 in 4 sale days reached your bank within ${lagDays} day${lagDays === 1 ? "" : "s"}, so Vista counts projected sales as cash ${lagDays} day${lagDays === 1 ? "" : "s"} after the sale.`,
  };
}
