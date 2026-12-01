/**
 * Builds the minimal, aggregated context for a decision brief from engine
 * output. Deliberately excludes transaction descriptions, categories, file
 * names, business names and decision labels: anything that came from the
 * uploaded file or free-text input is untrusted and never reaches the model.
 */
import type { LedgerAnalysis } from "@/lib/finance";
import type { WorkspaceModel, Decision } from "@/lib/workspace/model";
import type { AlternativeId, BriefContext, LimitationId } from "./types";

type Metric = BriefContext["metrics"][string];

export function buildBriefContext(
  model: WorkspaceModel,
  analysis: LedgerAnalysis,
  decision: Decision | null,
  opts: { reserveCents: number; bankBalanceCents: number | null; revenueChangePct: number; variableExpenseChangePct: number; isSample: boolean }
): BriefContext | null {
  // No bank balance, no decision, or no evaluation → nothing to explain. Never guess.
  if (opts.bankBalanceCents === null || !decision || !model.evaluation || !model.after || !model.before || !model.alternatives) return null;

  const ev = model.evaluation;
  const after = model.after;
  const alt = model.alternatives;
  const s = analysis.settlement!;
  const usd = (cents: number, kind: Metric["kind"]): Metric => ({ value: Math.round(cents) / 100, unit: "usd", kind });
  const date = (d: string, kind: Metric["kind"]): Metric => ({ value: d, unit: "date", kind });

  const metrics: BriefContext["metrics"] = {
    bank_balance: usd(opts.bankBalanceCents, "input"),
    reserve: usd(opts.reserveCents, "input"),
    purchase_amount: usd(decision.amountCents, "input"),
    purchase_date: date(decision.date, "input"),
    available_before: usd(model.before.available.estimateCents, "projection"),
    available_after: usd(after.available.estimateCents, "projection"),
    lowest_weak: usd(ev.downside.minBalance.cents, "projection"),
    lowest_weak_date: date(ev.downside.minBalance.date, "projection"),
    lowest_normal: usd(ev.baseline.minBalance.cents, "projection"),
    lowest_normal_date: date(ev.baseline.minBalance.date, "projection"),
    headroom_weak: usd(ev.downsideHeadroomCents, "projection"),
    headroom_normal: usd(ev.baselineHeadroomCents, "projection"),
    ending_normal: usd(after.baseline.endingBalanceCents, "projection"),
    horizon_end: date(model.horizon.end, "projection"),
    bills_total: usd(model.upcomingTotalCents, "projection"),
    history_days: { value: analysis.baseline!.window.days, unit: "days", kind: "historical" },
    settlement_lag_days: { value: s.lagDays, unit: "days", kind: s.lagIsAssumed ? "input" : "historical" },
  };
  if (opts.revenueChangePct !== 0) metrics.sales_change = { value: opts.revenueChangePct, unit: "percent", kind: "input" };
  if (opts.variableExpenseChangePct !== 0) metrics.cost_change = { value: opts.variableExpenseChangePct, unit: "percent", kind: "input" };
  if (ev.downside.firstDateBelowZero) metrics.first_below_zero_date = date(ev.downside.firstDateBelowZero, "projection");

  const evidence: BriefContext["evidence"] = [
    { id: "decision", type: "decision", metric_ids: ["purchase_amount", "purchase_date"] },
    { id: "lowest_point", type: "lowest_point", metric_ids: ["lowest_weak", "lowest_weak_date"] },
    { id: "sales_pattern", type: "sales_pattern", metric_ids: ["history_days"] },
  ];
  model.upcoming.slice(0, 6).forEach((u, i) => {
    metrics[`bill_${i + 1}_amount`] = usd(u.obligation.amountCents, u.obligation.source === "manual" ? "input" : "historical");
    metrics[`bill_${i + 1}_date`] = date(u.date, "projection");
    evidence.push({ id: `bill_${i + 1}`, type: "bill", metric_ids: [`bill_${i + 1}_amount`, `bill_${i + 1}_date`] });
  });
  if (s.pendingTotalCents > 0) {
    metrics.in_transit = usd(s.pendingTotalCents, "historical");
    metrics.in_transit_date = date(s.pending[s.pending.length - 1].expectedDate, "projection");
    evidence.push({ id: "pending_deposits", type: "pending_deposit", metric_ids: ["in_transit", "in_transit_date"] });
  }
  const dupes = analysis.ingest.stats.duplicateRows;
  if (dupes > 0) {
    metrics.duplicate_rows = { value: dupes, unit: "count", kind: "historical" };
    evidence.push({ id: "data_duplicates", type: "data_check", metric_ids: ["duplicate_rows"] });
  }

  const alternatives: AlternativeId[] = [];
  if (ev.verdict === "fits") alternatives.push("proceed_as_planned");
  if (ev.verdict !== "fits" && alt.maxFittingAmountCents > 0) {
    alternatives.push("reduce_to_max");
    metrics.max_fitting_amount = usd(alt.maxFittingAmountCents, "projection");
  }
  if (ev.verdict !== "fits" && alt.earliestFittingDate && alt.earliestFittingDate !== decision.date) {
    alternatives.push("move_to_earliest");
    metrics.earliest_fitting_date = date(alt.earliestFittingDate, "projection");
  }

  const limitations: LimitationId[] = ["weekday_pattern_only", "bank_balance_user_entered"];
  if (!model.activeObligations.some((o) => o.source === "manual")) limitations.push("bills_may_be_missing");
  if (model.upcoming.length === 0) limitations.push("no_bills_found");
  if (analysis.baseline!.window.days < 56) limitations.push("history_short");
  if (s.lagIsAssumed) limitations.push("settlement_assumed");
  if (dupes > 0) limitations.push("duplicates_flagged");
  if (s.overdueTotalCents > 0) limitations.push("overdue_deposits");
  if (opts.isSample) limitations.push("synthetic_sample");

  return { version: 1, verdict: ev.verdict, decision_kind: decision.kind, metrics, evidence, limitations, alternatives };
}

/** Stable FNV-1a hash of the context, so a brief can be matched to the scenario it describes. */
export function hashContext(ctx: BriefContext): string {
  const stable = (v: unknown): string =>
    Array.isArray(v)
      ? `[${v.map(stable).join(",")}]`
      : v && typeof v === "object"
        ? `{${Object.keys(v as object)
            .sort()
            .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
            .join(",")}}`
        : JSON.stringify(v);
  let h = 0x811c9dc5;
  for (const ch of stable(ctx)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
