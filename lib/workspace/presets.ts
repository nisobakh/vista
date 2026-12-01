import type { DecisionKind } from "./model";

/**
 * Example decisions for the sample business. Verdicts on the sample (checked
 * against the engine): generator fits; used fryer today doesn't fit but fits a
 * day later, once in-transit card sales land; trailer deposit is tight; pay
 * yourself fits. On an uploaded file the same examples are recomputed.
 */
export const PRESETS: { kind: DecisionKind; label: string; amountCents: number; dayOffset: number }[] = [
  { kind: "equipment", label: "Replacement generator", amountCents: 120_000, dayOffset: 2 },
  { kind: "equipment", label: "Used fryer, paid today", amountCents: 330_000, dayOffset: 0 },
  { kind: "expense", label: "Catering trailer deposit", amountCents: 680_000, dayOffset: 25 },
  { kind: "owner_draw", label: "Pay yourself", amountCents: 150_000, dayOffset: 5 },
];

