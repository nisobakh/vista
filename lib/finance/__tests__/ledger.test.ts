import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { ingestTransactions } from "../ingest";
import { reconcilePayouts, summarizeLedger } from "../ledger";
import { detectRecurringObligations } from "../recurring";
import type { Transaction } from "../types";

const SAMPLE = fs.readFileSync(path.resolve(__dirname, "../../../public/maria_transactions.csv"), "utf8");
const sample = ingestTransactions(SAMPLE);

/**
 * Reference values computed independently of this engine, with a Python
 * csv + decimal.Decimal script over public/maria_transactions.csv during the
 * Phase 1 audit (2026-11-30). They are not derived from engine output.
 */
const REF = {
  rows: 296,
  grossSales: 3_740_784,
  refunds: -29_707,
  fees: -95_498,
  operatingExpenses: -1_940_612,
  netOperating: 1_674_967,
  payouts: 3_577_552,
  legacyNetAllRows: 5_252_519,
  last7Corrected: 5_844, // 2026-02-01..07, payouts excluded
  last7Legacy: 293_759,
};

describe("sample ledger (independent reference values)", () => {
  it("ingests every row with no issues", () => {
    expect(sample.ok).toBe(true);
    expect(sample.stats.validRows).toBe(REF.rows);
    expect(sample.issues).toEqual([]);
    expect(sample.stats.dateRange).toEqual({ start: "2025-11-11", end: "2026-02-07", days: 89 });
  });

  const s = summarizeLedger(sample.transactions);
  it("matches reference totals on the merchant cash basis", () => {
    expect(s.grossSales.cents).toBe(REF.grossSales);
    expect(s.refunds.cents).toBe(REF.refunds);
    expect(s.processingFees.cents).toBe(REF.fees);
    expect(s.operatingExpenses.cents).toBe(REF.operatingExpenses);
    expect(s.netOperatingCashFlow.cents).toBe(REF.netOperating);
    expect(s.transfersExcluded.cents).toBe(REF.payouts);
  });

  it("fixes the sale/payout double count (legacy summed every row)", () => {
    const legacy = sample.transactions.reduce((x, t) => x + t.amountCents, 0);
    expect(legacy).toBe(REF.legacyNetAllRows);
    expect(legacy - s.netOperatingCashFlow.cents).toBe(REF.payouts);
  });

  it("counts each fee exactly once", () => {
    expect(s.processingFees.evidenceIds).toHaveLength(76);
    // Payouts are already net of fees, so including them would deduct fees twice.
    expect(s.netOperatingCashFlow.evidenceIds.some((id) => s.transfersExcluded.evidenceIds.includes(id))).toBe(false);
  });

  it("computes the last 7 days with inclusive date boundaries", () => {
    const w = summarizeLedger(sample.transactions, { start: "2026-02-01", end: "2026-02-07" });
    expect(w.period.days).toBe(7);
    expect(w.netOperatingCashFlow.cents).toBe(REF.last7Corrected);
    expect(w.netOperatingCashFlow.cents + w.transfersExcluded.cents).toBe(REF.last7Legacy);
  });

  it("breaks expenses down by category with evidence that sums to the total", () => {
    const cats = Object.values(s.operatingExpensesByCategory);
    expect(cats.reduce((x, m) => x + m.cents, 0)).toBe(s.operatingExpenses.cents);
    expect(s.operatingExpensesByCategory["commissary_rent"].cents).toBe(-540_000);
    const byId = new Map(sample.transactions.map((t) => [t.id, t]));
    for (const m of cats) expect(m.evidenceIds.reduce((x, id) => x + byId.get(id)!.amountCents, 0)).toBe(m.cents);
  });

  it("reconciles payouts to sales net of fees", () => {
    const r = reconcilePayouts(sample.transactions);
    expect(r.salesNetOfFeesCents).toBe(REF.grossSales + REF.fees);
    expect(r.payoutsCents).toBe(REF.payouts);
    expect(r.unsettledCents).toBe(67_734); // final day's sale, not yet deposited
    expect(r.salesAfterLastPayout.cents).toBe(67_734);
    expect(r.reconciles).toBe(true);
  });

  it("flags payouts that do not reconcile", () => {
    const extra: Transaction = { ...sample.transactions.find((t) => t.type === "payout")!, id: "row-x", amountCents: 500_000 };
    expect(reconcilePayouts([...sample.transactions, extra]).reconciles).toBe(false);
  });

  it("detects exactly the three monthly bills", () => {
    const o = detectRecurringObligations(sample.transactions, "2026-02-07");
    expect(o.map((x) => [x.label, x.amountCents, x.schedule])).toEqual([
      ["Monthly commissary kitchen rent", 180_000, { kind: "monthly", dayOfMonth: 1 }],
      ["Monthly business insurance", 34_000, { kind: "monthly", dayOfMonth: 15 }],
      ["Monthly propane refill", 18_500, { kind: "monthly", dayOfMonth: 20 }],
    ]);
    expect(o[0].evidenceIds).toHaveLength(3);
  });
});

describe("recurring detection rules", () => {
  const mk = (date: string, cents: number, description = "Rent"): Transaction => ({
    id: `row-${date}-${cents}`,
    rowNumber: 0,
    date,
    amountCents: -cents,
    type: "expense",
    category: "rent",
    description,
    classification: "operating_expense",
  });
  it("ignores amounts that vary by more than 10%", () => {
    expect(detectRecurringObligations([mk("2026-01-01", 1000), mk("2026-02-01", 1500)], "2026-02-10")).toEqual([]);
  });
  it("ignores bills that appear twice in a month", () => {
    expect(detectRecurringObligations([mk("2026-01-01", 1000), mk("2026-01-03", 1000), mk("2026-02-01", 1000)], "2026-02-10")).toEqual([]);
  });
  it("ignores series that stopped more than 45 days ago", () => {
    expect(detectRecurringObligations([mk("2025-10-01", 1000), mk("2025-11-01", 1000)], "2026-02-10")).toEqual([]);
  });
  it("ignores dates that drift more than 3 days", () => {
    expect(detectRecurringObligations([mk("2026-01-01", 1000), mk("2026-02-08", 1000)], "2026-02-10")).toEqual([]);
  });
});

describe("ledger invariants (property-based)", () => {
  const nonTransfers = sample.transactions.filter((t) => t.classification !== "transfer");

  it("transfers never change net operating cash flow, whatever their amount", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -1e8, max: 1e8 }), { maxLength: 20 }), (amounts) => {
        const transfers: Transaction[] = amounts.map((a, i) => ({
          ...nonTransfers[0],
          id: `t-${i}`,
          amountCents: a,
          type: "payout",
          classification: "transfer",
        }));
        const base = summarizeLedger(nonTransfers).netOperatingCashFlow.cents;
        expect(summarizeLedger([...nonTransfers, ...transfers]).netOperatingCashFlow.cents).toBe(base);
      })
    );
  });

  it("summaries do not depend on row order", () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(sample.transactions, { minLength: sample.transactions.length }), (shuffled) => {
        const a = summarizeLedger(shuffled);
        expect(a.netOperatingCashFlow.cents).toBe(REF.netOperating);
        expect(a.grossSales.cents).toBe(REF.grossSales);
      }),
      { numRuns: 25 }
    );
  });

  it("net = sales + refunds + fees + operating expenses for any subset", () => {
    fc.assert(
      fc.property(fc.subarray(sample.transactions, { minLength: 1 }), (sub) => {
        const s = summarizeLedger(sub);
        expect(s.netOperatingCashFlow.cents).toBe(
          s.grossSales.cents + s.refunds.cents + s.processingFees.cents + s.operatingExpenses.cents
        );
      }),
      { numRuns: 50 }
    );
  });
});

describe("legacy compatibility layer used by the summary bar and widget", async () => {
  const { parseMariaTransactionsCsv, netLast7Days, biggestExpenseInLatestMonth } = await import("../../maria-transactions");
  const txns = parseMariaTransactionsCsv(SAMPLE);
  it("now reports the corrected 7-day net (was +$2,937.59)", () => {
    expect(netLast7Days(txns)).toBe(58.44);
  });
  it("biggest expense this month is unchanged", () => {
    expect(biggestExpenseInLatestMonth(txns)).toBe(-1800);
  });
  it("returns no rows for an invalid file instead of falling back", () => {
    expect(parseMariaTransactionsCsv("not,a,ledger\n1,2,3")).toEqual([]);
  });
});
