/**
 * Decision brief contracts.
 *
 * Design rule: the model never writes a number. It references engine metrics
 * with {{metric_id}} placeholders, which Vista fills from the engine at render
 * time. The model also only picks from engine-provided evidence ids,
 * limitation ids and alternative ids. See docs/financial-methodology.md §AI.
 */
import { z } from "zod";

export const VERDICTS = ["fits", "tight", "does_not_fit"] as const;
export const DECISION_KINDS = ["equipment", "repair", "expense", "owner_draw"] as const;

export const LIMITATION_IDS = [
  "weekday_pattern_only", // projection repeats recent weekday pattern; no seasons/events
  "bank_balance_user_entered", // Vista doesn't see the bank
  "bills_may_be_missing", // costs paid outside the file are invisible unless added
  "no_bills_found", // no scheduled bills in the next 30 days
  "history_short", // under 8 weeks of data
  "settlement_assumed", // deposit delay assumed, not measured
  "duplicates_flagged", // identical rows present and still counted
  "overdue_deposits", // sales with no matching deposit, not counted
  "synthetic_sample", // sample business, not a real merchant
] as const;
export type LimitationId = (typeof LIMITATION_IDS)[number];

export const ALTERNATIVE_IDS = ["proceed_as_planned", "reduce_to_max", "move_to_earliest"] as const;
export type AlternativeId = (typeof ALTERNATIVE_IDS)[number];

const id = z.string().regex(/^[a-z0-9_:]{1,40}$/);

/** Everything the model is allowed to see. No free text from the uploaded file. */
export const BriefContextSchema = z
  .object({
    version: z.literal(1),
    verdict: z.enum(VERDICTS),
    decision_kind: z.enum(DECISION_KINDS),
    metrics: z.record(
      id,
      z
        .object({
          value: z.union([z.number().finite(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
          unit: z.enum(["usd", "date", "days", "percent", "count"]),
          kind: z.enum(["input", "historical", "projection"]),
        })
        .strict()
    ),
    evidence: z
      .array(
        z
          .object({
            id,
            type: z.enum(["bill", "pending_deposit", "sales_pattern", "lowest_point", "decision", "data_check"]),
            metric_ids: z.array(id).max(4),
          })
          .strict()
      )
      .max(16),
    limitations: z.array(z.enum(LIMITATION_IDS)).max(LIMITATION_IDS.length),
    alternatives: z.array(z.enum(ALTERNATIVE_IDS)).max(ALTERNATIVE_IDS.length),
  })
  .strict();
export type BriefContext = z.infer<typeof BriefContextSchema>;

/**
 * Shape requested from the model (OpenAI structured outputs, strict mode).
 * Kept free of keywords strict mode may not support (lengths, patterns); those
 * rules are enforced by validateBrief instead.
 */
export const ModelBriefSchema = z.object({
  verdict: z.enum(VERDICTS),
  summary: z.string(),
  considerations: z.array(z.object({ text: z.string(), evidence_ids: z.array(z.string()) })),
  uncertainties: z.array(z.object({ text: z.string(), limitation_id: z.string() })),
  alternatives: z.array(z.object({ alternative_id: z.string(), reason: z.string() })),
  next_step: z.object({ text: z.string(), alternative_id: z.string().nullable() }),
});
export type ModelBrief = z.infer<typeof ModelBriefSchema>;

export type BriefSource = "ai" | "rules";

export interface DecisionBrief {
  source: BriefSource;
  /** Hash of the context it was written for; used to detect stale briefs. */
  contextHash: string;
  model?: string;
  brief: ModelBrief;
  /** Why an AI brief was not used, when source is "rules". */
  fallbackReason?: "disabled" | "unavailable" | "rejected" | "timeout" | "rate_limited" | "not_requested";
  validationErrors?: string[];
}
