import { daysBetween, type IsoDate } from "./dates";
import type { Cents } from "./money";
import type { Classification, Transaction } from "./types";

/** A computed figure plus the exact transactions it was computed from. */
export interface Metric {
  cents: Cents;
  evidenceIds: string[];
}

export interface LedgerSummary {
  period: { start: IsoDate; end: IsoDate; days: number };
  grossSales: Metric;
  refunds: Metric;
  netSales: Metric;
  processingFees: Metric;
  operatingExpenses: Metric;
  operatingExpensesByCategory: Record<string, Metric>;
  /** Sales − refunds − fees − operating expenses. Transfers excluded. */
  netOperatingCashFlow: Metric;
  /** Reported for transparency only; never part of cash flow. */
  transfersExcluded: Metric;
}

function metric(txns: Transaction[]): Metric {
  let cents = 0;
  for (const t of txns) cents += t.amountCents;
  return { cents, evidenceIds: txns.map((t) => t.id) };
}

function inRange(t: Transaction, start: IsoDate, end: IsoDate) {
  return t.date >= start && t.date <= end;
}

/**
 * Summarize the ledger on the merchant cash basis (see methodology):
 * revenue is recognised at the sale, fees and refunds are separate outflows,
 * and payouts are transfers between the merchant's own accounts.
 */
export function summarizeLedger(
  transactions: readonly Transaction[],
  range?: { start: IsoDate; end: IsoDate }
): LedgerSummary {
  if (!transactions.length && !range) throw new Error("summarizeLedger needs transactions or a range");
  const dates = transactions.map((t) => t.date).sort();
  const start = range?.start ?? dates[0];
  const end = range?.end ?? dates[dates.length - 1];
  const txns = transactions.filter((t) => inRange(t, start, end));
  const of = (c: Classification) => txns.filter((t) => t.classification === c);

  const opex = of("operating_expense");
  const byCategory: Record<string, Metric> = {};
  for (const cat of [...new Set(opex.map((t) => t.category))].sort()) {
    byCategory[cat] = metric(opex.filter((t) => t.category === cat));
  }

  const sales = of("revenue");
  const refunds = of("refund");
  return {
    period: { start, end, days: daysBetween(start, end) + 1 },
    grossSales: metric(sales),
    refunds: metric(refunds),
    netSales: metric([...sales, ...refunds]),
    processingFees: metric(of("processing_fee")),
    operatingExpenses: metric(opex),
    operatingExpensesByCategory: byCategory,
    netOperatingCashFlow: metric(txns.filter((t) => t.classification !== "transfer")),
    transfersExcluded: metric(of("transfer")),
  };
}

export interface PayoutReconciliation {
  /** Gross sales − processing fees: what the processor owes the merchant. */
  salesNetOfFeesCents: Cents;
  payoutsCents: Cents;
  /** salesNetOfFees − payouts. Positive = still in transit to the bank at the end of the file. */
  unsettledCents: Cents;
  /** Sales after the last payout date (expected to make up the unsettled amount). */
  salesAfterLastPayout: Metric;
  reconciles: boolean;
  explanation: string;
}

/**
 * Checks that payouts are the settlement of sales net of fees, which is what
 * justifies treating them as transfers. Refunds are not netted, because in the
 * sample ledger they are paid separately (payout = sale − fee, exactly).
 */
export function reconcilePayouts(transactions: readonly Transaction[]): PayoutReconciliation {
  const sum = (c: Classification) =>
    transactions.filter((t) => t.classification === c).reduce((s, t) => s + t.amountCents, 0);
  const payouts = transactions.filter((t) => t.type === "payout");
  const salesNetOfFees = sum("revenue") + sum("processing_fee");
  const payoutsCents = payouts.reduce((s, t) => s + t.amountCents, 0);
  const unsettled = salesNetOfFees - payoutsCents;

  const lastPayout = payouts.map((t) => t.date).sort().pop();
  const pending = transactions.filter(
    (t) =>
      (t.classification === "revenue" || t.classification === "processing_fee") &&
      (lastPayout === undefined || t.date >= lastPayout)
  );
  // Sales on the last payout date or later have not been paid out yet.
  const pendingSales = pending.filter((t) => t.classification === "revenue");
  const pendingNet = pending.reduce((s, t) => s + t.amountCents, 0);

  const reconciles = payouts.length > 0 && unsettled >= 0 && unsettled <= Math.max(pendingNet, 0);
  return {
    salesNetOfFeesCents: salesNetOfFees,
    payoutsCents,
    unsettledCents: unsettled,
    salesAfterLastPayout: metric(pendingSales),
    reconciles,
    explanation: !payouts.length
      ? "No payouts in the file; nothing to reconcile."
      : reconciles
        ? "Payouts match sales net of fees; the remainder is sales from the final day(s) not yet deposited."
        : "Payouts do not match sales net of fees. Some deposits may be missing or include other money.",
  };
}
