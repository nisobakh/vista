"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { LedgerAnalysis } from "@/lib/finance";
import { dollars, shortDate } from "@/lib/workspace/format";
import { cn } from "@/lib/utils";

type Tone = "ok" | "warn" | "info";
const ICON = { ok: CheckCircle2, warn: AlertTriangle, info: Info } as const;
const TONE = { ok: "text-forest", warn: "text-caution", info: "text-ink-3" } as const;

function Check({ tone, title, children }: { tone: Tone; title: string; children?: React.ReactNode }) {
  const Icon = ICON[tone];
  return (
    <li className="flex gap-3 py-3">
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", TONE[tone])} aria-label={tone === "ok" ? "OK" : tone === "warn" ? "Needs a look" : "Note"} />
      <div className="min-w-0 flex-1 text-[14px]">
        <p className="text-ink">{title}</p>
        {children && <div className="mt-1 leading-relaxed text-ink-2">{children}</div>}
      </div>
    </li>
  );
}

export function DataHealth({
  analysis,
  excludeDuplicates,
  onExcludeDuplicates,
  onShowFlagged,
}: {
  analysis: LedgerAnalysis;
  excludeDuplicates: boolean;
  onExcludeDuplicates: (v: boolean) => void;
  onShowFlagged: () => void;
}) {
  const { ingest, summary, reconciliation, settlement, detectedObligations, baseline } = analysis;
  const st = ingest.stats;
  const invalid = ingest.issues.filter((i) => i.severity === "error" && i.rowNumber);
  const dupes = ingest.issues.filter((i) => i.code === "duplicate_row");
  const [showInvalid, setShowInvalid] = useState(false);

  return (
    <section aria-labelledby="health-heading">
      <h2 id="health-heading" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
        Can you trust these numbers?
      </h2>
      <p className="mt-1 text-[14px] text-ink-2">
        What Vista checked in your file before calculating anything.
      </p>
      <ul className="mt-2 divide-y divide-rule border-y border-rule">
        <Check
          tone={st.invalidRows ? "warn" : "ok"}
          title={`${st.validRows.toLocaleString()} of ${st.dataRows.toLocaleString()} rows read, ${shortDate(st.dateRange!.start)} to ${shortDate(st.dateRange!.end)} (${st.dateRange!.days} days)`}
        >
          {st.invalidRows > 0 && (
            <>
              {st.invalidRows} row{st.invalidRows === 1 ? "" : "s"} couldn&apos;t be used and {st.invalidRows === 1 ? "is" : "are"} left out.{" "}
              <button type="button" onClick={() => setShowInvalid((v) => !v)} className="font-medium text-ink underline decoration-rule underline-offset-[3px]">
                {showInvalid ? "Hide" : "Show"} them
              </button>
              {showInvalid && (
                <ul className="mt-2 space-y-0.5 text-[13px]">
                  {invalid.slice(0, 30).map((i, k) => (
                    <li key={k}>{i.message}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Check>

        <Check
          tone={dupes.length ? "warn" : "ok"}
          title={dupes.length ? `${dupes.length} row${dupes.length === 1 ? " looks" : "s look"} identical to an earlier one` : "No identical rows"}
        >
          {dupes.length > 0 && (
            <>
              Two identical produce runs on one day can be real, so Vista {excludeDuplicates ? "is leaving them out because you asked" : "still counts them"}.{" "}
              <button type="button" onClick={onShowFlagged} className="font-medium text-ink underline decoration-rule underline-offset-[3px]">
                Review them
              </button>
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px]">
                <input type="checkbox" checked={excludeDuplicates} onChange={(e) => onExcludeDuplicates(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--forest))]" />
                Leave identical rows out of the calculation
              </label>
            </>
          )}
        </Check>

        <Check
          tone={reconciliation && (reconciliation.reconciles || reconciliation.payoutsCents === 0) ? "ok" : "warn"}
          title={
            summary && summary.transfersExcluded.evidenceIds.length
              ? `${summary.transfersExcluded.evidenceIds.length} payouts (${dollars(summary.transfersExcluded.cents)}) treated as transfers, not income`
              : "No payouts in the file"
          }
        >
          {settlement?.explanation}{" "}
          {summary && summary.transfersExcluded.evidenceIds.length > 0 &&
            "A payout moves money you already earned from a sale into your bank. Counting both would double your income."}
        </Check>

        <Check
          tone={detectedObligations.length ? "ok" : "info"}
          title={
            detectedObligations.length
              ? `${detectedObligations.length} repeating bill${detectedObligations.length === 1 ? "" : "s"} found`
              : "No repeating bills found"
          }
        >
          {detectedObligations.map((o) => o.label).join(", ")}
        </Check>

        {baseline && baseline.window.days < 56 && (
          <Check tone="warn" title={`Only ${baseline.window.days} days of history`}>
            Patterns are firmer with 8 weeks or more. Treat the projection as rough.
          </Check>
        )}

        <Check tone="info" title="What your file can't tell Vista">
          Your bank balance (you enter it), and any costs paid outside your card processor or this file, like rent from another account,
          payroll, loans or taxes. Add those as bills.
        </Check>
      </ul>
    </section>
  );
}
