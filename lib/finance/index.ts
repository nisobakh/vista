/**
 * Vista financial engine. Pure, deterministic functions only — no I/O, no LLM.
 * Methodology: docs/financial-methodology.md
 */
export * from "./money";
export * from "./dates";
export * from "./types";
export * from "./ingest";
export * from "./ledger";
export * from "./recurring";
export * from "./forecast";
export * from "./settlement";

import { ingestTransactions, type IngestOptions, type IngestResult } from "./ingest";
import { reconcilePayouts, summarizeLedger, type LedgerSummary, type PayoutReconciliation } from "./ledger";
import { detectRecurringObligations } from "./recurring";
import { buildBaseline, type Baseline } from "./forecast";
import { analyzeSettlement, type SettlementAnalysis } from "./settlement";
import type { ScheduledObligation } from "./types";

export interface LedgerAnalysis {
  ingest: IngestResult;
  summary: LedgerSummary | null;
  reconciliation: PayoutReconciliation | null;
  detectedObligations: ScheduledObligation[];
  baseline: Baseline | null;
  settlement: SettlementAnalysis | null;
}

/** One call from raw file text to everything the forecast needs (history only — no projections). */
export function analyzeLedger(text: string, options?: IngestOptions & { lookbackDays?: number }): LedgerAnalysis {
  const ingest = ingestTransactions(text, options);
  if (!ingest.ok) {
    return { ingest, summary: null, reconciliation: null, detectedObligations: [], baseline: null, settlement: null };
  }
  const txns = ingest.transactions;
  const asOf = ingest.stats.dateRange!.end;
  const detectedObligations = detectRecurringObligations(txns, asOf);
  return {
    ingest,
    summary: summarizeLedger(txns),
    reconciliation: reconcilePayouts(txns),
    detectedObligations,
    baseline: buildBaseline(txns, { asOf, lookbackDays: options?.lookbackDays, recurring: detectedObligations }),
    settlement: analyzeSettlement(txns, asOf),
  };
}
