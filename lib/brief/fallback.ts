/**
 * Rule-based brief: same shape as the AI brief, written from templates so the
 * workspace always has an explanation. It is never labelled as AI.
 */
import type { BriefContext, LimitationId, ModelBrief } from "./types";

const LIMITATION_TEXT: Record<LimitationId, string> = {
  weekday_pattern_only: "The projection repeats your recent weekday pattern. Holidays, weather and events aren't included.",
  bank_balance_user_entered: "Your bank balance is the figure you entered. Vista can't see your bank.",
  bills_may_be_missing: "Bills paid outside this file, like payroll or rent from another account, aren't counted unless you add them.",
  no_bills_found: "No bills are scheduled in the next month, which may mean some are missing.",
  history_short: "Your file covers only {{history_days}} days, so the pattern is rough.",
  settlement_assumed: "Your file doesn't show when card sales reach the bank, so Vista assumes {{settlement_lag_days}} days.",
  duplicates_flagged: "Some rows look identical and are still counted. Review them in the data check.",
  overdue_deposits: "Some older sales have no matching deposit and aren't counted.",
  synthetic_sample: "This is a sample business with made-up data.",
};

export function limitationText(id: LimitationId): string {
  return LIMITATION_TEXT[id];
}

/** Uncertainties worth surfacing first, most decision-relevant first. */
const PRIORITY: LimitationId[] = [
  "no_bills_found",
  "settlement_assumed",
  "history_short",
  "duplicates_flagged",
  "overdue_deposits",
  "bills_may_be_missing",
  "weekday_pattern_only",
  "bank_balance_user_entered",
  "synthetic_sample",
];

export function ruleBasedBrief(ctx: BriefContext): ModelBrief {
  const has = (m: string) => m in ctx.metrics;
  const negative = has("first_below_zero_date");

  const summary = {
    fits: "This fits. Even if sales run weak, your balance stays above your {{reserve}} reserve through {{horizon_end}}, with a low point of {{lowest_weak}} on {{lowest_weak_date}}.",
    tight:
      "This is tight. With normal sales you stay above your {{reserve}} reserve, but if sales run weak your balance dips to {{lowest_weak}} on {{lowest_weak_date}}, below the reserve.",
    does_not_fit: negative
      ? "This doesn't fit. Even with normal sales your balance would fall to {{lowest_normal}} on {{lowest_normal_date}}, and below zero on {{first_below_zero_date}} if sales run weak."
      : "This doesn't fit. Even with normal sales your balance would fall to {{lowest_normal}} on {{lowest_normal_date}}, below your {{reserve}} reserve.",
  }[ctx.verdict];

  const considerations: ModelBrief["considerations"] = [
    { text: "The lowest point if sales run weak is {{lowest_weak}} on {{lowest_weak_date}}.", evidence_ids: ["lowest_point"] },
  ];
  const bills = ctx.evidence.filter((e) => e.type === "bill");
  const biggest = bills
    .map((e) => ({ e, amt: Number(ctx.metrics[e.metric_ids[0]]?.value ?? 0) }))
    .sort((a, b) => b.amt - a.amt)[0];
  if (biggest) {
    considerations.push({
      text: `Your largest bill in this period is {{${biggest.e.metric_ids[0]}}} on {{${biggest.e.metric_ids[1]}}}.`,
      evidence_ids: [biggest.e.id],
    });
  }
  if (has("in_transit")) {
    considerations.push({
      text: "{{in_transit}} of card sales is still on its way and only counts from {{in_transit_date}}.",
      evidence_ids: ["pending_deposits"],
    });
  }

  const alternatives: ModelBrief["alternatives"] = [];
  if (ctx.alternatives.includes("reduce_to_max"))
    alternatives.push({ alternative_id: "reduce_to_max", reason: "Spending up to {{max_fitting_amount}} on the same day keeps your reserve even if sales run weak." });
  if (ctx.alternatives.includes("move_to_earliest"))
    alternatives.push({ alternative_id: "move_to_earliest", reason: "Paying the full amount on {{earliest_fitting_date}} instead keeps your reserve even if sales run weak." });
  if (ctx.alternatives.includes("proceed_as_planned"))
    alternatives.push({ alternative_id: "proceed_as_planned", reason: "The plan as entered keeps your reserve in both cases." });

  // Prefer keeping the full purchase on a later date over shrinking it: the owner usually needs the item itself.
  const first =
    alternatives.find((a) => a.alternative_id === "move_to_earliest") ??
    alternatives.find((a) => a.alternative_id === "reduce_to_max");
  const next_step: ModelBrief["next_step"] =
    ctx.verdict === "fits"
      ? {
          text: ctx.limitations.includes("bills_may_be_missing")
            ? "Before you commit, add any bills this file can't see, then check again."
            : "Keep an eye on your balance around {{lowest_weak_date}}.",
          alternative_id: "proceed_as_planned",
        }
      : first
        ? { text: first.reason, alternative_id: first.alternative_id }
        : { text: "No day in this projection keeps your reserve with this amount. Try a different amount, or check again once more cash has come in.", alternative_id: null };

  const uncertainties = PRIORITY.filter((l) => ctx.limitations.includes(l))
    .slice(0, 3)
    .map((l) => ({ text: LIMITATION_TEXT[l], limitation_id: l }));

  return { verdict: ctx.verdict, summary, considerations: considerations.slice(0, 3), uncertainties, alternatives, next_step };
}
