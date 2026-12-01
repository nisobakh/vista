import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { addDays, analyzeLedger, estimateAvailableToSpend, projectCashFlow } from "@/lib/finance";
import { buildWorkspace, suggestReserve, type WorkspaceInputs } from "../model";
import { niceTicks, parseMoneyInput } from "../format";

const analysis = analyzeLedger(fs.readFileSync(path.resolve(__dirname, "../../../public/maria_transactions.csv"), "utf8"));
const start = addDays(analysis.baseline!.asOf, 1);
const inputs: WorkspaceInputs = {
  bankBalanceCents: 410_000,
  reserveCents: 100_000,
  manualObligations: [],
  disabledObligationIds: [],
  revenueChangePct: 0,
  variableExpenseChangePct: 0,
  decision: null,
};

describe("workspace model ↔ engine consistency", () => {
  const m = buildWorkspace(analysis, inputs);

  it("uses the inferred settlement delay and in-transit deposits", () => {
    const direct = projectCashFlow({
      baseline: analysis.baseline!,
      startingBalanceCents: 410_000,
      obligations: analysis.detectedObligations,
      settlementLagDays: 2,
      pendingDeposits: analysis.settlement!.pending,
      revenueCase: "downside",
      reserveCents: 100_000,
      horizonDays: 30,
      adjustments: { revenueChangePct: 0, variableExpenseChangePct: 0 },
    });
    expect(m.before!.downside).toEqual(direct);
    expect(m.chart.map((r) => r.downside)).toEqual(direct.days.map((d) => d.endingBalanceCents));
  });

  it("available-to-spend equals the engine's estimate", () => {
    const direct = estimateAvailableToSpend({
      baseline: analysis.baseline!,
      startingBalanceCents: 410_000,
      obligations: analysis.detectedObligations,
      settlementLagDays: 2,
      pendingDeposits: analysis.settlement!.pending,
      reserveCents: 100_000,
      adjustments: { revenueChangePct: 0, variableExpenseChangePct: 0 },
    });
    expect(m.before!.available.estimateCents).toBe(direct.estimateCents);
  });

  it("the position statement adds up: bank − reserve − dip = available", () => {
    expect(410_000 - 100_000 - m.downsideDipCents!).toBe(m.before!.available.estimateCents);
  });

  it("does not count in-transit sales as spendable today", () => {
    // The pending $677.34 lands on Feb 9, so the first projected day can't use it.
    expect(m.before!.downside.days[0].depositsCents).toBe(0);
    expect(m.before!.downside.days[1].depositsCents).toBeGreaterThanOrEqual(67_734);
  });

  it("lists the three detected bills inside the horizon", () => {
    expect(m.upcoming.map((u) => [u.date, u.obligation.amountCents])).toEqual([
      ["2026-02-15", 34_000],
      ["2026-02-20", 18_500],
      ["2026-03-01", 180_000],
    ]);
    expect(m.upcomingTotalCents).toBe(232_500);
  });
});

describe("workspace inputs", () => {
  it("refuses to project without a bank balance", () => {
    const m = buildWorkspace(analysis, { ...inputs, bankBalanceCents: null });
    expect(m.before).toBeNull();
    expect(m.chart).toEqual([]);
    expect(m.upcoming).toHaveLength(3); // bills are still shown
  });

  it("switching off a detected bill never lowers available cash; adding a bill never raises it", () => {
    const base = buildWorkspace(analysis, inputs).before!.available.estimateCents;
    const off = buildWorkspace(analysis, { ...inputs, disabledObligationIds: [analysis.detectedObligations[0].id] });
    expect(off.before!.available.estimateCents).toBeGreaterThanOrEqual(base);
    expect(off.upcoming).toHaveLength(2);
    const added = buildWorkspace(analysis, {
      ...inputs,
      manualObligations: [{ id: "m", label: "Payroll", amountCents: 90_000, source: "manual", schedule: { kind: "once", date: start }, evidenceIds: [] }],
    });
    expect(added.before!.available.estimateCents).toBe(Math.max(0, base - 90_000));
  });

  it("ignores a decision dated outside the 30 days instead of guessing", () => {
    const m = buildWorkspace(analysis, { ...inputs, decision: { kind: "repair", label: "x", amountCents: 1000, date: addDays(start, 40) } });
    expect(m.evaluation).toBeNull();
    expect(m.after).toBeNull();
  });

  it("suggests a reserve of about a week of outgoings, in $50 steps", () => {
    const r = suggestReserve(analysis, analysis.detectedObligations);
    expect(r % 5_000).toBe(0);
    expect(r).toBeGreaterThan(0);
  });
});

describe("demo presets produce the verdicts the UI describes", () => {
  const verdict = (amountCents: number, offset: number) =>
    buildWorkspace(analysis, { ...inputs, decision: { kind: "equipment", label: "x", amountCents, date: addDays(start, offset) } });
  it("replacement generator fits", () => expect(verdict(120_000, 2).evaluation!.verdict).toBe("fits"));
  it("used fryer today doesn't fit, but fits the next day", () => {
    const m = verdict(330_000, 0);
    expect(m.evaluation!.verdict).toBe("does_not_fit");
    expect(m.alternatives!.earliestFittingDate).toBe(addDays(start, 1));
  });
  it("catering trailer deposit is tight", () => expect(verdict(680_000, 25).evaluation!.verdict).toBe("tight"));
  it("pay yourself fits", () => expect(verdict(150_000, 5).evaluation!.verdict).toBe("fits"));
});

describe("decision invariants (property-based)", () => {
  it("before/after differ by exactly the purchase from its date on (baseline)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000 }), fc.integer({ min: 0, max: 29 }), (amt, k) => {
        const m = buildWorkspace(analysis, { ...inputs, decision: { kind: "expense", label: "x", amountCents: amt, date: addDays(start, k) } });
        m.chart.forEach((r, i) => expect(r.baselineBefore - r.baseline).toBe(i >= k ? amt : 0));
      }),
      { numRuns: 40 }
    );
  });
});

describe("format helpers", () => {
  it("parses typed money without floats", () => {
    expect(parseMoneyInput("$1,200.5")).toBe(120_050);
    expect(parseMoneyInput("0.1")).toBe(10);
    expect(parseMoneyInput("-5")).toBeNull();
    expect(parseMoneyInput("12.345")).toBeNull();
  });
  it("produces round axis ticks that cover the range", () => {
    const t = niceTicks(2061, 9128);
    expect(t[0]).toBeLessThanOrEqual(2061);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(9128);
    expect(new Set(t.slice(1).map((v, i) => v - t[i])).size).toBe(1);
  });
});
