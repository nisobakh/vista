/**
 * Compatibility layer for the existing summary bar and widget. All parsing and
 * math now goes through the financial engine in lib/finance (integer cents,
 * payouts treated as transfers). Values are returned in dollars for display only.
 */
import { addDays } from "./finance/dates";
import { ingestTransactions } from "./finance/ingest";
import { summarizeLedger } from "./finance/ledger";
import type { Transaction } from "./finance/types";

export type MariaTransaction = Transaction;

export function parseMariaTransactionsCsv(text: string): MariaTransaction[] {
  const result = ingestTransactions(text);
  return result.ok ? result.transactions : [];
}

function latestDate(transactions: MariaTransaction[]): string {
  return transactions.reduce((max, tx) => (tx.date > max ? tx.date : max), transactions[0].date);
}

/**
 * Net operating cash flow over the last 7 days (inclusive) relative to the
 * latest transaction. Payouts are excluded: they move money that was already
 * counted as a sale, so including them double-counts sales and fees.
 */
export function netLast7Days(transactions: MariaTransaction[]): number {
  if (transactions.length === 0) return 0;
  const end = latestDate(transactions);
  const summary = summarizeLedger(transactions, { start: addDays(end, -6), end });
  return summary.netOperatingCashFlow.cents / 100;
}

/** Largest single outflow (excluding transfers) in the calendar month of the latest transaction. */
export function biggestExpenseInLatestMonth(transactions: MariaTransaction[]): number {
  if (transactions.length === 0) return 0;
  const monthPrefix = latestDate(transactions).slice(0, 7);
  let min = 0;
  for (const tx of transactions) {
    if (!tx.date.startsWith(monthPrefix) || tx.classification === "transfer") continue;
    if (tx.amountCents < min) min = tx.amountCents;
  }
  return min / 100;
}
