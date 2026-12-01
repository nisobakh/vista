import {
  addDays,
  dayOfMonth,
  dayOfWeek,
  daysBetween,
  daysInMonth,
  eachDay,
  WEEKDAY_NAMES,
  type IsoDate,
} from "./dates";
import { applyPercentChange, roundCents, type Cents } from "./money";
import type { ScheduledObligation, Transaction } from "./types";
import type { PendingDeposit } from "./settlement";

/* ───────────────────────── Historical baseline ───────────────────────── */

export interface WeekdayBaseline {
  dayOfWeek: number;
  name: string;
  /** Calendar days of this weekday in the window (days with no sales count as $0). */
  observedDays: number;
  meanGrossSalesCents: Cents;
  /** Lower of the mean and the 25th percentile of daily gross sales — the "weak but normal" day used by the downside case. */
  p25GrossSalesCents: Cents;
  evidenceIds: string[];
}

export interface Baseline {
  kind: "historical";
  asOf: IsoDate;
  window: { start: IsoDate; end: IsoDate; days: number };
  weekdays: WeekdayBaseline[];
  /** Refunds as a share of gross sales in the window (0.01 = 1%). */
  refundRate: number;
  /** Processing fees as a share of gross sales in the window. */
  feeRate: number;
  /** Non-recurring operating expenses per day (fractional cents; distributed exactly when projected). */
  variableExpensePerDayCents: number;
  evidence: { refundIds: string[]; feeIds: string[]; variableExpenseIds: string[]; excludedRecurringIds: string[] };
  assumptions: string[];
}

export const DEFAULT_LOOKBACK_DAYS = 56;

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Build an explainable baseline from the most recent `lookbackDays` of history:
 * weekday averages of gross sales, refund and fee rates as a share of sales,
 * and a flat daily rate for operating expenses that are not scheduled bills.
 */
export function buildBaseline(
  transactions: readonly Transaction[],
  opts: { asOf?: IsoDate; lookbackDays?: number; recurring?: readonly ScheduledObligation[] } = {}
): Baseline {
  if (!transactions.length) throw new Error("buildBaseline needs at least one transaction");
  const dates = transactions.map((t) => t.date).sort();
  const asOf = opts.asOf ?? dates[dates.length - 1];
  const lookback = opts.lookbackDays ?? DEFAULT_LOOKBACK_DAYS;
  const earliest = addDays(asOf, -(lookback - 1));
  const start = dates[0] > earliest ? dates[0] : earliest;
  const windowDays = eachDay(start, asOf);
  const inWindow = transactions.filter((t) => t.date >= start && t.date <= asOf);

  const salesByDate = new Map<IsoDate, Transaction[]>();
  for (const t of inWindow) {
    if (t.classification === "revenue") salesByDate.set(t.date, [...(salesByDate.get(t.date) ?? []), t]);
  }

  const weekdays: WeekdayBaseline[] = WEEKDAY_NAMES.map((name, dow) => {
    const days = windowDays.filter((d) => dayOfWeek(d) === dow);
    const totals = days.map((d) => (salesByDate.get(d) ?? []).reduce((s, t) => s + t.amountCents, 0));
    const sorted = [...totals].sort((a, b) => a - b);
    const sum = totals.reduce((s, v) => s + v, 0);
    const mean = days.length ? roundCents(sum / days.length) : 0;
    return {
      dayOfWeek: dow,
      name,
      observedDays: days.length,
      meanGrossSalesCents: mean,
      // Capped at the mean: with one low outlier (e.g. a rained-out day) the
      // 25th percentile can exceed the mean, and a downside case must never be rosier.
      p25GrossSalesCents: Math.min(mean, roundCents(percentile(sorted, 0.25))),
      evidenceIds: days.flatMap((d) => (salesByDate.get(d) ?? []).map((t) => t.id)),
    };
  });

  const gross = inWindow.filter((t) => t.classification === "revenue").reduce((s, t) => s + t.amountCents, 0);
  const refunds = inWindow.filter((t) => t.classification === "refund");
  const fees = inWindow.filter((t) => t.classification === "processing_fee");
  const recurringIds = new Set((opts.recurring ?? []).flatMap((o) => o.evidenceIds));
  const opex = inWindow.filter((t) => t.classification === "operating_expense");
  const variable = opex.filter((t) => !recurringIds.has(t.id));
  const rate = (txns: Transaction[]) => (gross > 0 ? -txns.reduce((s, t) => s + t.amountCents, 0) / gross : 0);

  return {
    kind: "historical",
    asOf,
    window: { start, end: asOf, days: windowDays.length },
    weekdays,
    refundRate: rate(refunds),
    feeRate: rate(fees),
    variableExpensePerDayCents: -variable.reduce((s, t) => s + t.amountCents, 0) / windowDays.length,
    evidence: {
      refundIds: refunds.map((t) => t.id),
      feeIds: fees.map((t) => t.id),
      variableExpenseIds: variable.map((t) => t.id),
      excludedRecurringIds: opex.filter((t) => recurringIds.has(t.id)).map((t) => t.id),
    },
    assumptions: [
      `Sales: average of each weekday over ${windowDays.length} days (${start} to ${asOf}); days with no sales count as $0.`,
      "Refunds and processing fees: same share of sales as in that window.",
      "Other expenses that are not scheduled bills: spread evenly per day at the window's average.",
      "Scheduled bills: detected monthly bills plus any you enter, on their due dates.",
    ],
  };
}

/* ───────────────────────────── Projection ───────────────────────────── */

export type RevenueCase = "baseline" | "downside";

export interface Purchase {
  id: string;
  label: string;
  /** Positive outflow. */
  amountCents: Cents;
  date: IsoDate;
}

/** User assumptions layered on top of the historical baseline. */
export interface ScenarioAdjustments {
  /** e.g. -20 = sales 20% lower than the baseline. */
  revenueChangePct?: number;
  /** Applies to variable (non-scheduled) expenses. */
  variableExpenseChangePct?: number;
  purchases?: Purchase[];
}

export interface ForecastInput {
  baseline: Baseline;
  /**
   * User-entered SETTLED bank cash at the end of `baseline.asOf`. Card sales not
   * yet deposited are not part of it; pass them as `pendingDeposits`.
   */
  startingBalanceCents: Cents;
  /**
   * Days between a card sale and its deposit (see settlement.ts). Projected
   * sales minus fees arrive this many days later. 0 = same day (Phase 1 behaviour).
   */
  settlementLagDays?: number;
  /** Sales already made before `asOf` that land in the bank during the horizon. */
  pendingDeposits?: readonly PendingDeposit[];
  obligations: readonly ScheduledObligation[];
  horizonDays?: number;
  /** Defaults to the day after `baseline.asOf`. */
  startDate?: IsoDate;
  revenueCase?: RevenueCase;
  adjustments?: ScenarioAdjustments;
  reserveCents?: Cents;
}

export interface ForecastDay {
  date: IsoDate;
  dayOfWeek: number;
  /** Sales recognised (made) this day. Informational: cash arrives as `depositsCents`. */
  grossSalesCents: Cents;
  /** Processing fees on this day's sales (netted out of the later deposit). */
  feesCents: Cents;
  /** Card proceeds (sales − fees) that reach the bank this day, including pending deposits. */
  depositsCents: Cents;
  refundsCents: Cents;
  variableExpensesCents: Cents;
  scheduled: { obligationId: string; label: string; amountCents: Cents }[];
  purchases: { purchaseId: string; label: string; amountCents: Cents }[];
  netCents: Cents;
  endingBalanceCents: Cents;
}

export interface Forecast {
  kind: "projection";
  revenueCase: RevenueCase;
  startDate: IsoDate;
  endDate: IsoDate;
  startingBalanceCents: Cents;
  reserveCents: Cents;
  days: ForecastDay[];
  totals: {
    grossSalesCents: Cents;
    depositsCents: Cents;
    refundsCents: Cents;
    feesCents: Cents;
    variableExpensesCents: Cents;
    scheduledCents: Cents;
    purchasesCents: Cents;
    netCents: Cents;
  };
  endingBalanceCents: Cents;
  /** Sales (net of fees and refunds) made in the horizon whose deposit falls after its last day. Not in `endingBalanceCents`. */
  inTransitAtEndCents: Cents;
  /** Lowest balance including the starting balance (dated `baseline.asOf`). */
  minBalance: { cents: Cents; date: IsoDate };
  firstDateBelowZero: IsoDate | null;
  firstDateBelowReserve: IsoDate | null;
  disclaimer: string;
}

export const DISCLAIMER =
  "Projection based on recent patterns and your assumptions. It is an estimate, not a guarantee of future cash.";

function assertInt(name: string, v: number) {
  if (!Number.isSafeInteger(v)) throw new RangeError(`${name} must be an integer number of cents`);
}

function assertPct(name: string, v: number | undefined) {
  if (v === undefined) return;
  if (!Number.isFinite(v) || v < -100 || v > 1000) throw new RangeError(`${name} must be between -100 and 1000`);
}

function obligationDueOn(o: ScheduledObligation, date: IsoDate): boolean {
  if (o.schedule.kind === "once") return o.schedule.date === date;
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const due = Math.min(o.schedule.dayOfMonth, daysInMonth(y, m)); // e.g. the 31st → last day of short months
  return dayOfMonth(date) === due;
}

export function projectCashFlow(input: ForecastInput): Forecast {
  const horizon = input.horizonDays ?? 30;
  const reserve = input.reserveCents ?? 0;
  const adj = input.adjustments ?? {};
  const revenueCase = input.revenueCase ?? "baseline";
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 366) throw new RangeError("horizonDays must be 1–366");
  const lag = input.settlementLagDays ?? 0;
  if (!Number.isInteger(lag) || lag < 0 || lag > 14) throw new RangeError("settlementLagDays must be 0–14");
  assertInt("startingBalanceCents", input.startingBalanceCents);
  assertInt("reserveCents", reserve);
  if (reserve < 0) throw new RangeError("reserveCents cannot be negative");
  assertPct("revenueChangePct", adj.revenueChangePct);
  assertPct("variableExpenseChangePct", adj.variableExpenseChangePct);
  for (const o of input.obligations) {
    assertInt(`obligation ${o.id}`, o.amountCents);
    if (o.amountCents < 0) throw new RangeError(`obligation ${o.id} must be a positive outflow`);
  }
  for (const p of adj.purchases ?? []) {
    assertInt(`purchase ${p.id}`, p.amountCents);
    if (p.amountCents < 0) throw new RangeError(`purchase ${p.id} must be a positive outflow`);
  }

  const b = input.baseline;
  const startDate = input.startDate ?? addDays(b.asOf, 1);
  const dates = eachDay(startDate, addDays(startDate, horizon - 1));
  const variableRate =
    (b.variableExpensePerDayCents * (100 + (adj.variableExpenseChangePct ?? 0))) / 100;

  let balance = input.startingBalanceCents;
  let minBalance = { cents: balance, date: addDays(startDate, -1) };
  let firstBelowZero: IsoDate | null = balance < 0 ? minBalance.date : null;
  let firstBelowReserve: IsoDate | null = balance < reserve ? minBalance.date : null;

  // Per-day sales and fees first, so deposits can be shifted by the settlement lag.
  const sales = dates.map((date) => {
    const wd = b.weekdays[dayOfWeek(date)];
    const baseGross = revenueCase === "downside" ? wd.p25GrossSalesCents : wd.meanGrossSalesCents;
    const gross = applyPercentChange(baseGross, adj.revenueChangePct ?? 0);
    return { gross, fees: -roundCents(gross * b.feeRate), refunds: -roundCents(gross * b.refundRate) };
  });
  // Refunds belong to the sales they reverse, so they move on the same delay as the
  // deposit. This keeps "more sales never means less cash on any day" true.
  const refundOn = new Map<IsoDate, Cents>();
  const depositOn = new Map<IsoDate, Cents>();
  for (const p of input.pendingDeposits ?? []) {
    if (p.expectedDate >= startDate) depositOn.set(p.expectedDate, (depositOn.get(p.expectedDate) ?? 0) + p.amountCents);
  }
  let inTransitAtEnd = 0;
  sales.forEach((x, i) => {
    const target = i + lag;
    if (target < dates.length) {
      depositOn.set(dates[target], (depositOn.get(dates[target]) ?? 0) + x.gross + x.fees);
      refundOn.set(dates[target], (refundOn.get(dates[target]) ?? 0) + x.refunds);
    } else {
      inTransitAtEnd += x.gross + x.fees + x.refunds;
    }
  });

  const days: ForecastDay[] = [];
  dates.forEach((date, i) => {
    const dow = dayOfWeek(date);
    const { gross, fees } = sales[i];
    const deposits = depositOn.get(date) ?? 0;
    const refunds = refundOn.get(date) ?? 0;
    // Distribute fractional daily expense exactly: day i gets round(cum(i)) − round(cum(i−1)).
    const variable = -(roundCents(variableRate * (i + 1)) - roundCents(variableRate * i));
    const scheduled = input.obligations
      .filter((o) => obligationDueOn(o, date))
      .map((o) => ({ obligationId: o.id, label: o.label, amountCents: -o.amountCents }));
    const purchases = (adj.purchases ?? [])
      .filter((p) => p.date === date)
      .map((p) => ({ purchaseId: p.id, label: p.label, amountCents: -p.amountCents }));

    const net =
      deposits +
      refunds +
      variable +
      scheduled.reduce((s, x) => s + x.amountCents, 0) +
      purchases.reduce((s, x) => s + x.amountCents, 0);
    balance += net;
    if (balance < minBalance.cents) minBalance = { cents: balance, date };
    if (firstBelowZero === null && balance < 0) firstBelowZero = date;
    if (firstBelowReserve === null && balance < reserve) firstBelowReserve = date;

    days.push({
      date,
      dayOfWeek: dow,
      grossSalesCents: gross,
      feesCents: fees,
      depositsCents: deposits,
      refundsCents: refunds,
      variableExpensesCents: variable,
      scheduled,
      purchases,
      netCents: net,
      endingBalanceCents: balance,
    });
  });

  const total = (f: (d: ForecastDay) => number) => days.reduce((s, d) => s + f(d), 0);
  return {
    kind: "projection",
    revenueCase,
    startDate,
    endDate: dates[dates.length - 1],
    startingBalanceCents: input.startingBalanceCents,
    reserveCents: reserve,
    days,
    totals: {
      grossSalesCents: total((d) => d.grossSalesCents),
      depositsCents: total((d) => d.depositsCents),
      refundsCents: total((d) => d.refundsCents),
      feesCents: total((d) => d.feesCents),
      variableExpensesCents: total((d) => d.variableExpensesCents),
      scheduledCents: total((d) => d.scheduled.reduce((s, x) => s + x.amountCents, 0)),
      purchasesCents: total((d) => d.purchases.reduce((s, x) => s + x.amountCents, 0)),
      netCents: total((d) => d.netCents),
    },
    endingBalanceCents: balance,
    inTransitAtEndCents: inTransitAtEnd,
    minBalance,
    firstDateBelowZero: firstBelowZero,
    firstDateBelowReserve: firstBelowReserve,
    disclaimer: DISCLAIMER,
  };
}

/* ─────────────────────────── Decision support ─────────────────────────── */

export interface AvailableToSpend {
  reserveCents: Cents;
  baseline: { availableCents: Cents; minBalance: Forecast["minBalance"] };
  downside: { availableCents: Cents; minBalance: Forecast["minBalance"] };
  /** Headline figure: the downside (conservative) amount. */
  estimateCents: Cents;
  explanation: string;
  disclaimer: string;
}

/**
 * How much could be spent today without the projected balance falling below
 * the reserve at any point in the horizon. Because a purchase today lowers
 * every later balance by the same amount, this is (lowest projected balance −
 * reserve), floored at zero. Upcoming obligations are already inside the
 * projected balances, so they are respected automatically.
 */
export function estimateAvailableToSpend(
  input: Omit<ForecastInput, "revenueCase"> & { reserveCents: Cents }
): AvailableToSpend {
  const base = projectCashFlow({ ...input, revenueCase: "baseline" });
  const down = projectCashFlow({ ...input, revenueCase: "downside" });
  const avail = (f: Forecast) => Math.max(0, f.minBalance.cents - input.reserveCents);
  const estimate = avail(down);
  return {
    reserveCents: input.reserveCents,
    baseline: { availableCents: avail(base), minBalance: base.minBalance },
    downside: { availableCents: estimate, minBalance: down.minBalance },
    estimateCents: estimate,
    explanation:
      estimate > 0
        ? `In a weaker-than-usual month your lowest projected balance is on ${down.minBalance.date}. Spending more than this today would take you below your reserve then.`
        : `In a weaker-than-usual month your projected balance already falls to or below your reserve by ${down.minBalance.date}.`,
    disclaimer: DISCLAIMER,
  };
}

export type PurchaseVerdict = "fits" | "tight" | "does_not_fit";

export interface PurchaseEvaluation {
  verdict: PurchaseVerdict;
  purchase: Purchase;
  /** Lowest balance minus reserve with the purchase (negative = shortfall). */
  baselineHeadroomCents: Cents;
  downsideHeadroomCents: Cents;
  baseline: Forecast;
  downside: Forecast;
  explanation: string;
}

/**
 * fits         → stays above the reserve even in the downside case
 * tight        → stays above the reserve only if sales are normal
 * does_not_fit → goes below the reserve even with normal sales
 */
export function evaluatePurchase(
  input: Omit<ForecastInput, "revenueCase"> & { reserveCents: Cents },
  purchase: Purchase
): PurchaseEvaluation {
  const startDate = input.startDate ?? addDays(input.baseline.asOf, 1);
  const offset = daysBetween(startDate, purchase.date);
  if (offset < 0 || offset >= (input.horizonDays ?? 30)) {
    throw new RangeError("purchase date must fall inside the forecast horizon");
  }
  const withPurchase = {
    ...input,
    adjustments: { ...input.adjustments, purchases: [...(input.adjustments?.purchases ?? []), purchase] },
  };
  const baseline = projectCashFlow({ ...withPurchase, revenueCase: "baseline" });
  const downside = projectCashFlow({ ...withPurchase, revenueCase: "downside" });
  const baseHead = baseline.minBalance.cents - input.reserveCents;
  const downHead = downside.minBalance.cents - input.reserveCents;
  const verdict: PurchaseVerdict = downHead >= 0 ? "fits" : baseHead >= 0 ? "tight" : "does_not_fit";
  const explanation = {
    fits: "Your balance stays above your reserve for the next 30 days, even if sales are weaker than usual.",
    tight: `With normal sales you stay above your reserve, but a weaker month would leave you short around ${downside.minBalance.date}.`,
    does_not_fit: `Even with normal sales this would take you below your reserve around ${baseline.minBalance.date}.`,
  }[verdict];
  return {
    verdict,
    purchase,
    baselineHeadroomCents: baseHead,
    downsideHeadroomCents: downHead,
    baseline,
    downside,
    explanation,
  };
}

/* ─────────────────────────── Alternatives ─────────────────────────── */

export interface PurchaseAlternatives {
  /** Largest amount that still "fits" (downside stays ≥ reserve) on the chosen date. */
  maxFittingAmountCents: Cents;
  /** Why the max is zero, when it is. */
  maxLimitedBy: "reserve_breached_before_date" | "reserve_breached_after_date" | null;
  /** First date in the horizon, on or after the chosen date, where the full amount fits. Null if none. */
  earliestFittingDate: IsoDate | null;
}

/**
 * Deterministic alternatives for a purchase. A purchase on day k lowers every
 * balance from day k on by its amount and leaves earlier days alone, so the
 * largest amount that keeps the downside path at or above the reserve is
 * (lowest downside balance from day k on − reserve), provided no earlier day
 * is already below the reserve.
 */
export function purchaseAlternatives(
  input: Omit<ForecastInput, "revenueCase"> & { reserveCents: Cents },
  purchase: Purchase
): PurchaseAlternatives {
  const startDate = input.startDate ?? addDays(input.baseline.asOf, 1);
  const horizon = input.horizonDays ?? 30;
  const k = daysBetween(startDate, purchase.date);
  if (k < 0 || k >= horizon) throw new RangeError("purchase date must fall inside the forecast horizon");

  const down = projectCashFlow({ ...input, revenueCase: "downside" });
  const before = [input.startingBalanceCents, ...down.days.slice(0, k).map((d) => d.endingBalanceCents)];
  const after = down.days.slice(k).map((d) => d.endingBalanceCents);
  const minBefore = Math.min(...before);
  const minAfter = Math.min(...after);

  let maxFittingAmountCents = 0;
  let maxLimitedBy: PurchaseAlternatives["maxLimitedBy"] = null;
  if (minBefore < input.reserveCents) maxLimitedBy = "reserve_breached_before_date";
  else if (minAfter <= input.reserveCents) maxLimitedBy = minAfter < input.reserveCents ? "reserve_breached_after_date" : null;
  if (!maxLimitedBy) maxFittingAmountCents = Math.max(0, minAfter - input.reserveCents);

  let earliestFittingDate: IsoDate | null = null;
  for (let i = k; i < horizon; i++) {
    const date = addDays(startDate, i);
    if (evaluatePurchase(input, { ...purchase, date }).verdict === "fits") {
      earliestFittingDate = date;
      break;
    }
  }
  return { maxFittingAmountCents, maxLimitedBy, earliestFittingDate };
}
