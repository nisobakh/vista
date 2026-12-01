import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { analyzeLedger } from "..";
import { addDays, eachDay, dayOfWeek } from "../dates";
import { ingestTransactions } from "../ingest";
import {
  buildBaseline,
  estimateAvailableToSpend,
  evaluatePurchase,
  projectCashFlow,
  type ForecastInput,
} from "../forecast";
import type { ScheduledObligation } from "../types";

/*
 * Hand-built fixture: two weeks, Sun 2026-01-04 → Sat 2026-01-17.
 * Closed Mondays. $100 sales every open day except the last Saturday ($300).
 * 3% fees, one $14 refund (1% of $1,400 gross), $140 produce (= $10/day), one payout.
 * Every expected number below was worked out by hand from these rules.
 */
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

const fx = ingestTransactions(fixtureText());
const fxBaseline = buildBaseline(fx.transactions, { lookbackDays: 14 });
const rentOnce: ScheduledObligation = {
  id: "manual:rent",
  label: "Rent",
  amountCents: 25_000,
  source: "manual",
  schedule: { kind: "once", date: "2026-01-20" },
  evidenceIds: [],
};
const fxInput: ForecastInput = {
  baseline: fxBaseline,
  startingBalanceCents: 100_000,
  obligations: [rentOnce],
  horizonDays: 7,
};

describe("baseline (hand-computed fixture)", () => {
  it("averages each weekday, counting closed days as $0", () => {
    expect(fxBaseline.window).toEqual({ start: "2026-01-04", end: "2026-01-17", days: 14 });
    const mean = fxBaseline.weekdays.map((w) => w.meanGrossSalesCents);
    expect(mean).toEqual([10_000, 0, 10_000, 10_000, 10_000, 10_000, 20_000]);
    expect(fxBaseline.weekdays[6].p25GrossSalesCents).toBe(15_000); // 100 + 0.25 × (300 − 100)
    expect(fxBaseline.weekdays[6].evidenceIds).toHaveLength(2);
  });
  it("derives fee and refund rates and the variable expense rate", () => {
    expect(fxBaseline.feeRate).toBeCloseTo(0.03, 10);
    expect(fxBaseline.refundRate).toBeCloseTo(0.01, 10);
    expect(fxBaseline.variableExpensePerDayCents).toBe(1_000);
  });
  it("never lets the downside exceed the mean (skewed weekday)", () => {
    // One rained-out Saturday among strong ones: p25 (300) would exceed the mean (262.50).
    const rows = ["date,amount,type"];
    ["2026-01-03", "2026-01-10", "2026-01-17"].forEach((d) => rows.push(`${d},300,sale`));
    rows.push("2026-01-24,150,sale");
    const b = buildBaseline(ingestTransactions(rows.join("\n")).transactions, { lookbackDays: 28 });
    expect(b.weekdays[6].meanGrossSalesCents).toBe(26_250);
    expect(b.weekdays[6].p25GrossSalesCents).toBe(26_250);
  });
  it("labels itself as historical and lists its assumptions", () => {
    expect(fxBaseline.kind).toBe("historical");
    expect(fxBaseline.assumptions.length).toBeGreaterThanOrEqual(3);
  });
});

describe("projectCashFlow (hand-computed fixture)", () => {
  const f = projectCashFlow(fxInput);
  it("projects each day from sales, refunds, fees, expenses and obligations", () => {
    expect(f.kind).toBe("projection");
    expect(f.startDate).toBe("2026-01-18");
    expect(f.days.map((d) => d.netCents)).toEqual([8_600, -1_000, -16_400, 8_600, 8_600, 8_600, 18_200]);
    expect(f.days.map((d) => d.endingBalanceCents)).toEqual([108_600, 107_600, 91_200, 99_800, 108_400, 117_000, 135_200]);
    expect(f.days[2].scheduled).toEqual([{ obligationId: "manual:rent", label: "Rent", amountCents: -25_000 }]);
  });
  it("reports totals, minimum and ending balance", () => {
    expect(f.totals).toEqual({
      grossSalesCents: 70_000,
      depositsCents: 67_900, // lag 0: sales − fees land the same day
      refundsCents: -700,
      feesCents: -2_100,
      variableExpensesCents: -7_000,
      scheduledCents: -25_000,
      purchasesCents: 0,
      netCents: 35_200,
    });
    expect(f.endingBalanceCents).toBe(135_200);
    expect(f.minBalance).toEqual({ cents: 91_200, date: "2026-01-20" });
    expect(f.firstDateBelowZero).toBeNull();
    expect(f.disclaimer).toMatch(/not a guarantee/);
  });
  it("uses the weaker weekday level in the downside case", () => {
    const d = projectCashFlow({ ...fxInput, revenueCase: "downside" });
    expect(d.days[6].netCents).toBe(13_400); // 150 − 1.50 − 4.50 − 10
    expect(d.endingBalanceCents).toBe(130_400);
  });
  it("applies revenue and expense adjustments", () => {
    const a = projectCashFlow({ ...fxInput, adjustments: { revenueChangePct: -50, variableExpenseChangePct: 100 } });
    // Sunday: 50 − 0.50 − 1.50 − 20 = 28
    expect(a.days[0].netCents).toBe(2_800);
  });
  it("detects negative balances", () => {
    // $50 start → 136, 126, then 126 − 164 = −38 on Tuesday
    const n = projectCashFlow({ ...fxInput, startingBalanceCents: 5_000 });
    expect(n.firstDateBelowZero).toBe("2026-01-20");
    expect(n.minBalance).toEqual({ cents: -3_800, date: "2026-01-20" });
  });
  it("detects dipping under the reserve", () => {
    expect(projectCashFlow({ ...fxInput, reserveCents: 95_000 }).firstDateBelowReserve).toBe("2026-01-20");
  });
  it("puts a day-31 bill on the last day of short months", () => {
    const monthly: ScheduledObligation = { ...rentOnce, id: "m", schedule: { kind: "monthly", dayOfMonth: 31 } };
    const g = projectCashFlow({ ...fxInput, obligations: [monthly], startDate: "2026-02-01", horizonDays: 28 });
    expect(g.days.filter((d) => d.scheduled.length).map((d) => d.date)).toEqual(["2026-02-28"]);
  });
  it("rejects invalid inputs", () => {
    expect(() => projectCashFlow({ ...fxInput, startingBalanceCents: 10.5 })).toThrow(RangeError);
    expect(() => projectCashFlow({ ...fxInput, horizonDays: 0 })).toThrow(RangeError);
    expect(() => projectCashFlow({ ...fxInput, adjustments: { revenueChangePct: -150 } })).toThrow(RangeError);
    expect(() => projectCashFlow({ ...fxInput, reserveCents: -1 })).toThrow(RangeError);
    expect(() =>
      projectCashFlow({ ...fxInput, adjustments: { purchases: [{ id: "p", label: "x", amountCents: -5, date: "2026-01-18" }] } })
    ).toThrow(RangeError);
  });
});

describe("decision support (hand-computed fixture)", () => {
  const input = { ...fxInput, reserveCents: 50_000 };
  it("available to spend = lowest projected balance − reserve", () => {
    const a = estimateAvailableToSpend(input);
    expect(a.baseline.availableCents).toBe(41_200); // 912 − 500
    expect(a.downside.availableCents).toBe(41_200);
    expect(a.estimateCents).toBe(41_200);
  });
  it("is zero, not negative, when the reserve is already at risk", () => {
    expect(estimateAvailableToSpend({ ...input, reserveCents: 200_000 }).estimateCents).toBe(0);
  });
  it("classifies purchases as fits / tight / does_not_fit at the exact boundaries", () => {
    const p = (amountCents: number, date: string) => evaluatePurchase(input, { id: "p", label: "x", amountCents, date });
    expect(p(41_200, "2026-01-18").verdict).toBe("fits");
    expect(p(41_201, "2026-01-18").verdict).toBe("does_not_fit");
    // Saturday purchase: baseline Sat 1,352 − 840 = 512 ≥ 500; downside 1,304 − 840 = 464 < 500
    const tight = p(84_000, "2026-01-24");
    expect(tight.verdict).toBe("tight");
    expect(tight.baselineHeadroomCents).toBe(1_200);
    expect(tight.downsideHeadroomCents).toBe(-3_600);
  });
  it("rejects purchases outside the horizon", () => {
    expect(() => evaluatePurchase(input, { id: "p", label: "x", amountCents: 1, date: "2026-02-20" })).toThrow(RangeError);
  });
});

/* ───────────── Property-based invariants on the real sample baseline ───────────── */

const sample = analyzeLedger(fs.readFileSync(path.resolve(__dirname, "../../../public/maria_transactions.csv"), "utf8"));
const sInput: ForecastInput = {
  baseline: sample.baseline!,
  startingBalanceCents: 410_000,
  obligations: sample.detectedObligations,
};
const pct = fc.integer({ min: -100, max: 300 });
const balance = fc.integer({ min: -10_000_000, max: 10_000_000 });
const dayIndex = fc.integer({ min: 0, max: 29 });
const amount = fc.integer({ min: 0, max: 5_000_000 });
const startDate = addDays(sample.baseline!.asOf, 1);

describe("forecast invariants (property-based)", () => {
  it("conserves cash: each ending balance = previous + that day's net", () => {
    fc.assert(
      fc.property(balance, pct, pct, (start, r, e) => {
        const f = projectCashFlow({ ...sInput, startingBalanceCents: start, adjustments: { revenueChangePct: r, variableExpenseChangePct: e } });
        let prev = start;
        for (const d of f.days) {
          expect(d.endingBalanceCents).toBe(prev + d.netCents);
          expect(d.netCents).toBe(
            d.depositsCents + d.refundsCents + d.variableExpensesCents +
              d.scheduled.reduce((s, x) => s + x.amountCents, 0) + d.purchases.reduce((s, x) => s + x.amountCents, 0)
          );
          prev = d.endingBalanceCents;
        }
        expect(f.endingBalanceCents).toBe(start + f.totals.netCents);
        for (const d of f.days) expect(Number.isSafeInteger(d.endingBalanceCents)).toBe(true);
      })
    );
  });

  it("higher expenses never increase projected cash", () => {
    fc.assert(
      fc.property(pct, pct, (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const fLo = projectCashFlow({ ...sInput, adjustments: { variableExpenseChangePct: lo } });
        const fHi = projectCashFlow({ ...sInput, adjustments: { variableExpenseChangePct: hi } });
        fHi.days.forEach((d, i) => expect(d.endingBalanceCents).toBeLessThanOrEqual(fLo.days[i].endingBalanceCents));
      })
    );
  });

  it("higher sales never decrease projected cash", () => {
    fc.assert(
      fc.property(pct, pct, (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const fLo = projectCashFlow({ ...sInput, adjustments: { revenueChangePct: lo } });
        const fHi = projectCashFlow({ ...sInput, adjustments: { revenueChangePct: hi } });
        fHi.days.forEach((d, i) => expect(d.endingBalanceCents).toBeGreaterThanOrEqual(fLo.days[i].endingBalanceCents));
      })
    );
  });

  it("a larger obligation never increases projected cash", () => {
    fc.assert(
      fc.property(amount, amount, dayIndex, (a, b, i) => {
        const date = addDays(startDate, i);
        const ob = (c: number): ScheduledObligation => ({ ...rentOnce, amountCents: c, schedule: { kind: "once", date } });
        const fA = projectCashFlow({ ...sInput, obligations: [...sInput.obligations, ob(Math.min(a, b))] });
        const fB = projectCashFlow({ ...sInput, obligations: [...sInput.obligations, ob(Math.max(a, b))] });
        fB.days.forEach((d, k) => expect(d.endingBalanceCents).toBeLessThanOrEqual(fA.days[k].endingBalanceCents));
      })
    );
  });

  it("a purchase lowers balances by exactly its amount from its date on, and nothing before", () => {
    fc.assert(
      fc.property(amount, dayIndex, (amt, i) => {
        const date = addDays(startDate, i);
        const before = projectCashFlow(sInput);
        const after = projectCashFlow({ ...sInput, adjustments: { purchases: [{ id: "p", label: "x", amountCents: amt, date }] } });
        after.days.forEach((d, k) =>
          expect(d.endingBalanceCents).toBe(before.days[k].endingBalanceCents - (k >= i ? amt : 0))
        );
      })
    );
  });

  it("the downside case is never above the baseline", () => {
    fc.assert(
      fc.property(balance, pct, (start, r) => {
        const args = { ...sInput, startingBalanceCents: start, adjustments: { revenueChangePct: r } };
        const b = projectCashFlow({ ...args, revenueCase: "baseline" });
        const d = projectCashFlow({ ...args, revenueCase: "downside" });
        d.days.forEach((x, k) => expect(x.endingBalanceCents).toBeLessThanOrEqual(b.days[k].endingBalanceCents));
      })
    );
  });

  it("spending exactly the available amount today keeps the reserve in the downside case", () => {
    fc.assert(
      fc.property(balance, fc.integer({ min: 0, max: 2_000_000 }), (start, reserve) => {
        const args = { ...sInput, startingBalanceCents: start, reserveCents: reserve };
        const a = estimateAvailableToSpend(args);
        expect(a.estimateCents).toBeGreaterThanOrEqual(0);
        expect(a.estimateCents).toBeLessThanOrEqual(a.baseline.availableCents);
        if (a.estimateCents > 0) {
          const after = projectCashFlow({ ...args, startingBalanceCents: start - a.estimateCents, revenueCase: "downside" });
          expect(after.minBalance.cents).toBe(reserve);
        }
      })
    );
  });

  it("is deterministic", () => {
    expect(projectCashFlow(sInput)).toEqual(projectCashFlow(sInput));
  });
});
