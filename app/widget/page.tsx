"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { analyzeLedger, summarizeLedger, addDays, type LedgerAnalysis } from "@/lib/finance";
import { buildWorkspace } from "@/lib/workspace/model";
import { dollars, shortDate } from "@/lib/workspace/format";

// Same labelled sample assumptions as the workspace.
const SAMPLE_BANK = 410_000;
const SAMPLE_RESERVE = 100_000;

/**
 * Phone-widget concept: the one number a bank app doesn't show. Computed by
 * the same engine as the workspace, from the sample file.
 */
export default function WidgetPage() {
  const [analysis, setAnalysis] = useState<LedgerAnalysis | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch("/maria_transactions.csv")
      .then((r) => r.text())
      .then((t) => setAnalysis(analyzeLedger(t)))
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <p className="p-8 text-brick">The sample file couldn&apos;t be loaded.</p>;
  if (!analysis?.baseline) return <p className="p-8 text-ink-2" role="status">Loading…</p>;

  const m = buildWorkspace(analysis, {
    bankBalanceCents: SAMPLE_BANK,
    reserveCents: SAMPLE_RESERVE,
    manualObligations: [],
    disabledObligationIds: [],
    revenueChangePct: 0,
    variableExpenseChangePct: 0,
    decision: null,
  });
  const available = m.before!.available.estimateCents;
  const next = m.upcoming[0];
  const end = analysis.baseline.asOf;
  const net7 = summarizeLedger(analysis.ingest.transactions, { start: addDays(end, -6), end }).netOperatingCashFlow.cents;

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-4 py-10">
      <div className="w-full max-w-[340px] space-y-6">
        <p className="text-center text-[13px] text-ink-3">Widget concept · sample data (Maria&apos;s Tacos)</p>
        <div className="rounded-[20px] border border-rule bg-[hsl(var(--surface))] p-5 shadow-[0_10px_30px_-18px_rgba(42,33,27,0.35)]">
          <p className="text-[13px] text-ink-2">Safe to spend today</p>
          <p className={`num figure-xl mt-1 text-[48px] font-semibold leading-none ${available > 0 ? "text-forest" : "text-brick"}`}>
            {dollars(available)}
          </p>
          <dl className="num mt-4 space-y-1.5 border-t border-rule pt-3 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-ink-2">In the bank</dt>
              <dd className="text-ink">{dollars(SAMPLE_BANK)}</dd>
            </div>
            {next && (
              <div className="flex justify-between">
                <dt className="text-ink-2">
                  Next bill: {next.obligation.label.replace(/^Monthly /, "")}, {shortDate(next.date)}
                </dt>
                <dd className="text-ink">−{dollars(next.obligation.amountCents)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-ink-2">Reserve kept</dt>
              <dd className="text-ink">{dollars(SAMPLE_RESERVE)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-2">Net last 7 days</dt>
              <dd className="text-ink">{dollars(net7)}</dd>
            </div>
          </dl>
        </div>
        <p className="text-[14px] leading-relaxed text-ink-2">
          The food truck owners we interviewed checked their bank app several times a day. The balance felt like information, but it
          didn&apos;t subtract the bills about to land. This is the number it should show.
        </p>
        <p className="text-center text-[14px]">
          <Link href="/dashboard?demo=true" className="font-medium text-ink underline decoration-rule underline-offset-[3px]">
            Open the full workspace
          </Link>
        </p>
      </div>
    </div>
  );
}
