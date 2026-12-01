import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { analyzeLedger } from "..";
import { dayOfWeek, eachDay, addDays } from "../dates";
import { ingestTransactions } from "../ingest";
import { analyzeSettlement } from "../settlement";
import {
  buildBaseline,
  evaluatePurchase,
  projectCashFlow,
  purchaseAlternatives,
  type ForecastInput,
} from "../forecast";

/* Same two-week fixture as forecast.test.ts (hand-computed values). */
function fixtureText(): string {
  const rows = ["date\tamount\ttype\tcategory\tdescription"];
  for (const d of eachDay("2026-01-04", "2026-01-17")) {
    if (dayOfWeek(d) === 1) continue;
    const big = d === "2026-01-17";
    rows.push(`${d}\t${big ? "300.00" : "100.00"}\tsale\tfood_sales\tSales`);
    rows.push(`${d}\t${big ? "-9.00" : "-3.00"}\texpense\tprocessing_fees\tFees`);
  }
  rows.push("2026-01-08\t-14.00\trefund\trefunds\tRefund");
  rows.push("2026-01-07\t-140.00\texpense\tproduce\tProduce");
  rows.push("2026-01-05\t97.00\tpayout\tbank_deposit\tDeposit");
  return rows.join("\n");
}
const fx = ingestTransactions(fixtureText()).transactions;
const baseline = buildBaseline(fx, { lookbackDays: 14 });
const input: ForecastInput & { reserveCents: number } = {
  baseline,
  startingBalanceCents: 100_000,
  obligations: [
    { id: "rent", label: "Rent", amountCents: 25_000, source: "manual", schedule: { kind: "once", date: "2026-01-20" }, evidenceIds: [] },
  ],
  horizonDays: 7,
  reserveCents: 50_000,
};

describe("settlement analysis", () => {
  it("sample: all 76 payouts reconcile; lag covering 3 in 4 sale days is 2", () => {
    // Independent Python reference (grouped FIFO): lags {1: 47, 2: 29}, pending 2026-02-07 $677.34
    const s = analyzeSettlement(ingestTransactions(fs.readFileSync(path.resolve(__dirname, "../../../public/maria_transactions.csv"), "utf8")).transactions, "2026-02-07");
    expect(s.method).toBe("matched_payouts");
    expect(s.matchedPayouts).toBe(76);
    expect(s.totalPayouts).toBe(76);
    expect(s.lagDistribution).toEqual({ 1: 47, 2: 29 });
    expect(s.lagDays).toBe(2);
    expect(s.lagIsAssumed).toBe(false);
    expect(s.pending).toEqual([
      // row-297 is the file's last line (header = row 1)
      { saleDate: "2026-02-07", expectedDate: "2026-02-09", amountCents: 67_734, evidenceIds: ["row-297"] },
    ]);
    expect(s.overdue).toEqual([]);
  });

  it("fixture: splits undeposited sales into pending and overdue", () => {
    const s = analyzeSettlement(fx, "2026-01-17");
    expect(s.lagDays).toBe(1);
    expect(s.pending.map((p) => p.saleDate)).toEqual(["2026-01-14", "2026-01-15", "2026-01-16", "2026-01-17"]);
    expect(s.pendingTotalCents).toBe(58_200); // 3 × 97 + 291
    expect(s.pending.every((p) => p.expectedDate === "2026-01-18")).toBe(true);
    expect(s.overdueTotalCents).toBe(67_900); // 7 × 97: not counted as incoming cash
    expect(s.pendingTotalCents + s.overdueTotalCents).toBe(126_100);
  });

  it("assumes (and says so) when there are no payouts", () => {
    const s = analyzeSettlement(fx.filter((t) => t.type !== "payout"), "2026-01-17");
    expect(s).toMatchObject({ method: "no_payouts", lagIsAssumed: true, lagDays: 2, pending: [] });
  });

  it("does not trust payouts that don't reconcile", () => {
    const bad = fx.map((t) => (t.type === "payout" ? { ...t, amountCents: 12_345 } : t));
    expect(analyzeSettlement(bad, "2026-01-17")).toMatchObject({ method: "unreconciled", lagIsAssumed: true, pending: [] });
  });
});

describe("projection with settlement lag (hand-computed)", () => {
  const f = projectCashFlow({ ...input, settlementLagDays: 1 });
  it("deposits (and the refunds on those sales) arrive one day after the sale", () => {
    expect(f.days.map((d) => d.depositsCents)).toEqual([0, 9_700, 0, 9_700, 9_700, 9_700, 9_700]);
    expect(f.days.map((d) => d.refundsCents)).toEqual([0, -100, 0, -100, -100, -100, -100]);
    // Sun −10; Mon +97 −1 −10; Tue −10 −250; Wed–Sat +97 −1 −10
    expect(f.days.map((d) => d.endingBalanceCents)).toEqual([99_000, 107_600, 81_600, 90_200, 98_800, 107_400, 116_000]);
    expect(f.inTransitAtEndCents).toBe(19_200); // Saturday's $200 − $6 fees − $2 refunds
    expect(f.minBalance).toEqual({ cents: 81_600, date: "2026-01-20" });
  });
  it("counts pending deposits on their expected date", () => {
    const g = projectCashFlow({
      ...input,
      settlementLagDays: 1,
      pendingDeposits: [{ saleDate: "2026-01-17", expectedDate: "2026-01-18", amountCents: 29_100, evidenceIds: [] }],
    });
    expect(g.days[0].depositsCents).toBe(29_100);
    expect(g.endingBalanceCents).toBe(116_000 + 29_100);
  });
  it("conserves money: lag only moves cash in time (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5 }), (lag) => {
        const g = projectCashFlow({ ...input, settlementLagDays: lag });
        const sameDay = projectCashFlow({ ...input, settlementLagDays: 0 });
        expect(g.endingBalanceCents + g.inTransitAtEndCents).toBe(sameDay.endingBalanceCents);
      })
    );
  });
});

describe("purchase alternatives (hand-computed, lag 0)", () => {
  it("largest fitting amount on a date = lowest downside balance from that date − reserve", () => {
    const sat = purchaseAlternatives(input, { id: "p", label: "x", amountCents: 84_000, date: "2026-01-24" });
    expect(sat.maxFittingAmountCents).toBe(80_400); // 1,304 − 500
    expect(evaluatePurchase(input, { id: "p", label: "x", amountCents: 80_400, date: "2026-01-24" }).verdict).toBe("fits");
    expect(evaluatePurchase(input, { id: "p", label: "x", amountCents: 80_401, date: "2026-01-24" }).verdict).not.toBe("fits");
    expect(sat.earliestFittingDate).toBeNull(); // horizon ends that day
  });
  it("finds the first later date on which the full amount fits", () => {
    const sun = purchaseAlternatives(input, { id: "p", label: "x", amountCents: 45_000, date: "2026-01-18" });
    expect(sun.maxFittingAmountCents).toBe(41_200); // 912 − 500
    expect(sun.earliestFittingDate).toBe("2026-01-21"); // after Tuesday's rent: 998 − 450 = 548
  });
  it("reports when the reserve is already breached before the date", () => {
    const a = purchaseAlternatives({ ...input, reserveCents: 95_000 }, { id: "p", label: "x", amountCents: 100, date: "2026-01-23" });
    expect(a).toMatchObject({ maxFittingAmountCents: 0, maxLimitedBy: "reserve_breached_before_date" });
  });
});

describe("alternatives on the sample (property-based)", () => {
  const sample = analyzeLedger(fs.readFileSync(path.resolve(__dirname, "../../../public/maria_transactions.csv"), "utf8"));
  const sInput = {
    baseline: sample.baseline!,
    startingBalanceCents: 410_000,
    obligations: sample.detectedObligations,
    settlementLagDays: sample.settlement!.lagDays,
    pendingDeposits: sample.settlement!.pending,
    reserveCents: 100_000,
  };
  const start = addDays(sample.baseline!.asOf, 1);
  it("the max fitting amount fits and one cent more does not", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 29 }), fc.integer({ min: -500_000, max: 1_500_000 }), (k, startBal) => {
        const date = addDays(start, k);
        const args = { ...sInput, startingBalanceCents: startBal };
        const alt = purchaseAlternatives(args, { id: "p", label: "x", amountCents: 1, date });
        if (alt.maxFittingAmountCents > 0) {
          expect(evaluatePurchase(args, { id: "p", label: "x", amountCents: alt.maxFittingAmountCents, date }).verdict).toBe("fits");
          expect(evaluatePurchase(args, { id: "p", label: "x", amountCents: alt.maxFittingAmountCents + 1, date }).verdict).not.toBe("fits");
        }
      }),
      { numRuns: 40 }
    );
  });
});

describe("invariants with settlement delay (property-based)", () => {
  const sample = analyzeLedger(fs.readFileSync(path.resolve(__dirname, "../../../public/maria_transactions.csv"), "utf8"));
  const base = {
    baseline: sample.baseline!,
    startingBalanceCents: 410_000,
    obligations: sample.detectedObligations,
    pendingDeposits: sample.settlement!.pending,
  };
  const lag = fc.integer({ min: 0, max: 4 });
  const pct = fc.integer({ min: -100, max: 300 });
  it("higher sales never lower any day's balance", () => {
    fc.assert(
      fc.property(lag, pct, pct, (l, a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const fLo = projectCashFlow({ ...base, settlementLagDays: l, adjustments: { revenueChangePct: lo } });
        const fHi = projectCashFlow({ ...base, settlementLagDays: l, adjustments: { revenueChangePct: hi } });
        fHi.days.forEach((d, i) => expect(d.endingBalanceCents).toBeGreaterThanOrEqual(fLo.days[i].endingBalanceCents));
      })
    );
  });
  it("the downside case is never above the baseline", () => {
    fc.assert(
      fc.property(lag, pct, (l, r) => {
        const args = { ...base, settlementLagDays: l, adjustments: { revenueChangePct: r } };
        const b = projectCashFlow({ ...args, revenueCase: "baseline" });
        const d = projectCashFlow({ ...args, revenueCase: "downside" });
        d.days.forEach((x, k) => expect(x.endingBalanceCents).toBeLessThanOrEqual(b.days[k].endingBalanceCents));
      })
    );
  });
  it("a longer delay never raises any day's balance", () => {
    fc.assert(
      fc.property(lag, lag, (a, b) => {
        const [short, long] = a <= b ? [a, b] : [b, a];
        const fS = projectCashFlow({ ...base, settlementLagDays: short });
        const fL = projectCashFlow({ ...base, settlementLagDays: long });
        fL.days.forEach((d, i) => expect(d.endingBalanceCents).toBeLessThanOrEqual(fS.days[i].endingBalanceCents));
      })
    );
  });
});
