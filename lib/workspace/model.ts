/**
 * Workspace view model: pure function from (dataset analysis + user inputs) to
 * everything the decision workspace renders. No React, no I/O. Every number
 * the UI shows comes from here, which in turn calls lib/finance only.
 */
import {
  addDays,
  daysBetween,
  estimateAvailableToSpend,
  evaluatePurchase,
  projectCashFlow,
  purchaseAlternatives,
  roundCents,
  type AvailableToSpend,
  type Cents,
  type Forecast,
  type ForecastInput,
  type IsoDate,
  type LedgerAnalysis,
  type PurchaseAlternatives,
  type PurchaseEvaluation,
  type ScheduledObligation,
} from "@/lib/finance";

export const HORIZON_DAYS = 30;

export type DecisionKind = "equipment" | "repair" | "expense" | "owner_draw";

export interface Decision {
  kind: DecisionKind;
  label: string;
  amountCents: Cents;
  date: IsoDate;
}

export interface WorkspaceInputs {
  /** Settled bank cash at the end of the file's last day. Null until the user enters it. */
  bankBalanceCents: Cents | null;
  reserveCents: Cents;
  manualObligations: ScheduledObligation[];
  disabledObligationIds: string[];
  revenueChangePct: number;
  variableExpenseChangePct: number;
  decision: Decision | null;
}

export interface UpcomingBill {
  date: IsoDate;
  obligation: ScheduledObligation;
}

export interface ChartRow {
  date: IsoDate;
  baseline: Cents;
  downside: Cents;
  /** Baseline without the decision, for the "before" ghost line. */
  baselineBefore: Cents;
  bills: { label: string; amountCents: Cents }[];
  purchase: { label: string; amountCents: Cents } | null;
}

export interface Scenario {
  baseline: Forecast;
  downside: Forecast;
  available: AvailableToSpend;
}

export interface WorkspaceModel {
  asOf: IsoDate;
  horizon: { start: IsoDate; end: IsoDate; days: number };
  activeObligations: ScheduledObligation[];
  upcoming: UpcomingBill[];
  upcomingTotalCents: Cents;
  /** Null when the bank balance is missing: we refuse to guess it. */
  before: Scenario | null;
  after: Scenario | null;
  evaluation: PurchaseEvaluation | null;
  alternatives: PurchaseAlternatives | null;
  chart: ChartRow[];
  /** Largest drop from the bank balance to the lowest downside point (≥ 0). */
  downsideDipCents: Cents | null;
}

/** About one week of typical outgoings (variable costs + scheduled bills), rounded up to $50. */
export function suggestReserve(analysis: LedgerAnalysis, obligations: ScheduledObligation[]): Cents {
  const b = analysis.baseline;
  if (!b) return 0;
  const monthlyBills = obligations
    .filter((o) => o.schedule.kind === "monthly")
    .reduce((s, o) => s + o.amountCents, 0);
  const weekly = b.variableExpensePerDayCents * 7 + (monthlyBills * 7) / 30;
  return Math.ceil(roundCents(weekly) / 5_000) * 5_000;
}

function occurrences(o: ScheduledObligation, start: IsoDate, days: number): IsoDate[] {
  const out: IsoDate[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i);
    if (o.schedule.kind === "once") {
      if (o.schedule.date === d) out.push(d);
    } else {
      const y = Number(d.slice(0, 4));
      const m = Number(d.slice(5, 7));
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (Number(d.slice(8, 10)) === Math.min(o.schedule.dayOfMonth, dim)) out.push(d);
    }
  }
  return out;
}

export function buildWorkspace(analysis: LedgerAnalysis, inputs: WorkspaceInputs): WorkspaceModel {
  const baseline = analysis.baseline;
  const settlement = analysis.settlement;
  if (!baseline || !settlement) throw new Error("buildWorkspace needs a valid analysis");

  const asOf = baseline.asOf;
  const start = addDays(asOf, 1);
  const end = addDays(start, HORIZON_DAYS - 1);
  const activeObligations = [
    ...analysis.detectedObligations.filter((o) => !inputs.disabledObligationIds.includes(o.id)),
    ...inputs.manualObligations,
  ];
  const upcoming = activeObligations
    .flatMap((o) => occurrences(o, start, HORIZON_DAYS).map((date) => ({ date, obligation: o })))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.obligation.amountCents - a.obligation.amountCents));
  const upcomingTotalCents = upcoming.reduce((s, u) => s + u.obligation.amountCents, 0);

  const empty: WorkspaceModel = {
    asOf,
    horizon: { start, end, days: HORIZON_DAYS },
    activeObligations,
    upcoming,
    upcomingTotalCents,
    before: null,
    after: null,
    evaluation: null,
    alternatives: null,
    chart: [],
    downsideDipCents: null,
  };
  if (inputs.bankBalanceCents === null) return empty;

  const base: ForecastInput & { reserveCents: Cents } = {
    baseline,
    startingBalanceCents: inputs.bankBalanceCents,
    obligations: activeObligations,
    horizonDays: HORIZON_DAYS,
    settlementLagDays: settlement.lagDays,
    pendingDeposits: settlement.pending,
    reserveCents: inputs.reserveCents,
    adjustments: {
      revenueChangePct: inputs.revenueChangePct,
      variableExpenseChangePct: inputs.variableExpenseChangePct,
    },
  };
  const scenario = (input: typeof base): Scenario => ({
    baseline: projectCashFlow({ ...input, revenueCase: "baseline" }),
    downside: projectCashFlow({ ...input, revenueCase: "downside" }),
    available: estimateAvailableToSpend(input),
  });

  const before = scenario(base);
  let after: Scenario | null = null;
  let evaluation: PurchaseEvaluation | null = null;
  let alternatives: PurchaseAlternatives | null = null;
  const d = inputs.decision;
  const decisionValid =
    d !== null && d.amountCents > 0 && daysBetween(start, d.date) >= 0 && daysBetween(d.date, end) >= 0;
  if (d && decisionValid) {
    const purchase = { id: "decision", label: d.label, amountCents: d.amountCents, date: d.date };
    const withDecision = {
      ...base,
      adjustments: { ...base.adjustments, purchases: [purchase] },
    };
    after = scenario(withDecision);
    evaluation = evaluatePurchase(base, purchase);
    alternatives = purchaseAlternatives(base, purchase);
  }

  const shown = after ?? before;
  const chart: ChartRow[] = shown.baseline.days.map((day, i) => ({
    date: day.date,
    baseline: day.endingBalanceCents,
    downside: shown.downside.days[i].endingBalanceCents,
    baselineBefore: before.baseline.days[i].endingBalanceCents,
    bills: day.scheduled.map((s) => ({ label: s.label, amountCents: -s.amountCents })),
    purchase: day.purchases[0] ? { label: day.purchases[0].label, amountCents: -day.purchases[0].amountCents } : null,
  }));

  return {
    ...empty,
    before,
    after,
    evaluation,
    alternatives,
    chart,
    downsideDipCents: Math.max(0, inputs.bankBalanceCents - before.downside.minBalance.cents),
  };
}
