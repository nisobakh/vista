/**
 * Deterministic checks on a model-written brief. Any failure rejects the whole
 * brief; Vista then shows the rule-based brief instead. Nothing here calls a model.
 */
import { ModelBriefSchema, type BriefContext, type ModelBrief } from "./types";

export const LIMITS = {
  summary: 320,
  text: 240,
  considerations: [1, 3] as const,
  uncertainties: 3,
  alternatives: 3,
};

const PLACEHOLDER = /\{\{([a-z0-9_]{1,40})\}\}/g;

/** Claims the product must never make, whatever the scenario. */
const UNSUPPORTED: { re: RegExp; why: string }[] = [
  { re: /(?<!not a |no |isn't a |is not a )guarantee/i, why: "claims a guarantee" },
  { re: /\b(definitely|certainly|for sure|100%|risk[- ]free|no risk|can't go wrong)\b/i, why: "claims certainty" },
  { re: /\b(loan|borrow|credit card|line of credit|financing|refinanc|overdraft)\w*/i, why: "suggests debt" },
  { re: /\b(invest|stocks?|crypto|tax(es)?|lawyer|attorney|legal advice|financial advice)\b/i, why: "gives advice outside scope" },
  { re: /\b(will|is going to) (have|earn|make|sell)\b/i, why: "states a forecast as fact" },
];

/** Verdict words that contradict each verdict when they appear in the summary. */
const CONTRADICTS: Record<BriefContext["verdict"], RegExp> = {
  fits: /\b(doesn't fit|does not fit|can't afford|cannot afford|not affordable|won't fit|shortfall|too tight)\b/i,
  tight: /\b(doesn't fit|does not fit|comfortably|plenty of room|no problem|easily affordable)\b/i,
  does_not_fit: /\b((it|this|that|the purchase) (fits|works)|you can afford|affordable|safe to (buy|spend)|go ahead|plenty of room|comfortably)\b/i,
};

function texts(b: ModelBrief): { where: string; text: string }[] {
  return [
    { where: "summary", text: b.summary },
    ...b.considerations.map((c, i) => ({ where: `considerations[${i}]`, text: c.text })),
    ...b.uncertainties.map((u, i) => ({ where: `uncertainties[${i}]`, text: u.text })),
    ...b.alternatives.map((a, i) => ({ where: `alternatives[${i}]`, text: a.reason })),
    { where: "next_step", text: b.next_step.text },
  ];
}

export type ValidationResult = { ok: true; brief: ModelBrief } | { ok: false; errors: string[] };

export function validateBrief(raw: unknown, ctx: BriefContext): ValidationResult {
  const parsed = ModelBriefSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.slice(0, 5).map((i) => `schema: ${i.path.join(".") || "(root)"} ${i.message}`) };
  }
  const b = parsed.data;
  const errors: string[] = [];
  const metricIds = new Set(Object.keys(ctx.metrics));
  const evidenceIds = new Set(ctx.evidence.map((e) => e.id));
  const limitationIds = new Set<string>(ctx.limitations);
  const alternativeIds = new Set<string>(ctx.alternatives);

  // 1. Verdict is the engine's, not the model's.
  if (b.verdict !== ctx.verdict) errors.push(`verdict: "${b.verdict}" contradicts the engine's "${ctx.verdict}"`);

  // 2. Sizes.
  if (!b.summary.trim()) errors.push("summary: empty");
  if (b.summary.length > LIMITS.summary) errors.push(`summary: longer than ${LIMITS.summary} characters`);
  if (b.considerations.length < LIMITS.considerations[0] || b.considerations.length > LIMITS.considerations[1])
    errors.push(`considerations: need ${LIMITS.considerations[0]}–${LIMITS.considerations[1]}`);
  if (b.uncertainties.length > LIMITS.uncertainties) errors.push(`uncertainties: more than ${LIMITS.uncertainties}`);
  if (b.alternatives.length > LIMITS.alternatives) errors.push(`alternatives: more than ${LIMITS.alternatives}`);

  // 3. Every piece of text: no numbers of its own, only known placeholders, no unsupported claims.
  for (const { where, text } of texts(b)) {
    if (where !== "summary" && text.length > LIMITS.text) errors.push(`${where}: longer than ${LIMITS.text} characters`);
    for (const m of text.matchAll(PLACEHOLDER)) {
      if (!metricIds.has(m[1])) errors.push(`${where}: unknown metric {{${m[1]}}}`);
    }
    const bare = text.replace(PLACEHOLDER, "");
    if (/[0-9$%]/.test(bare)) errors.push(`${where}: contains a number or currency not taken from the engine`);
    if (/\{\{|\}\}/.test(bare)) errors.push(`${where}: malformed placeholder`);
    for (const u of UNSUPPORTED) if (u.re.test(text)) errors.push(`${where}: ${u.why}`);
  }

  // 4. Summary must not contradict the verdict.
  if (CONTRADICTS[ctx.verdict].test(b.summary)) errors.push(`summary: wording contradicts the "${ctx.verdict}" verdict`);

  // 5. Evidence, limitations and alternatives must come from the context.
  b.considerations.forEach((c, i) => {
    if (c.evidence_ids.length === 0) errors.push(`considerations[${i}]: cites no evidence`);
    for (const e of c.evidence_ids) if (!evidenceIds.has(e)) errors.push(`considerations[${i}]: unknown evidence id "${e}"`);
  });
  b.uncertainties.forEach((u, i) => {
    if (!limitationIds.has(u.limitation_id)) errors.push(`uncertainties[${i}]: unknown limitation "${u.limitation_id}"`);
  });
  b.alternatives.forEach((a, i) => {
    if (!alternativeIds.has(a.alternative_id)) errors.push(`alternatives[${i}]: "${a.alternative_id}" is not an alternative the engine offered`);
  });
  if (new Set(b.alternatives.map((a) => a.alternative_id)).size !== b.alternatives.length) errors.push("alternatives: duplicates");
  if (b.next_step.alternative_id !== null && !alternativeIds.has(b.next_step.alternative_id))
    errors.push(`next_step: "${b.next_step.alternative_id}" is not an alternative the engine offered`);

  return errors.length ? { ok: false, errors } : { ok: true, brief: b };
}
