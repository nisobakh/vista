"use client";

import { AlertTriangle } from "lucide-react";
import type { LedgerAnalysis } from "@/lib/finance";
import type { WorkspaceModel } from "@/lib/workspace/model";
import { billName, dayDate, dollars, exact, shortDate } from "@/lib/workspace/format";
import { cn } from "@/lib/utils";
import { MoneyField } from "./money-field";
import { AnimatedDollars } from "./animated-number";
import type { EvidenceTab } from "./evidence-sheet";

/**
 * The position bar: the one figure that answers "how much can I spend today",
 * the arithmetic that produced it with both user inputs editable in place,
 * and the assumptions that figure rests on, always visible.
 */
export function Position({
  model,
  analysis,
  bankBalanceCents,
  reserveCents,
  isSample,
  revenueChangePct,
  variableExpenseChangePct,
  onBankBalance,
  onReserve,
  onOpenEvidence,
  onView,
}: {
  model: WorkspaceModel;
  analysis: LedgerAnalysis;
  bankBalanceCents: number | null;
  reserveCents: number;
  isSample: boolean;
  revenueChangePct: number;
  variableExpenseChangePct: number;
  onBankBalance: (c: number | null) => void;
  onReserve: (c: number) => void;
  onOpenEvidence: (tab?: EvidenceTab) => void;
  onView: (v: "bills" | "data") => void;
}) {
  const s = analysis.settlement!;
  const before = model.before;

  if (!before || bankBalanceCents === null) {
    return (
      <section aria-labelledby="position-heading" className="rounded-lg border border-rule bg-surface p-6 shadow-panel sm:p-8">
        <div className="max-w-xl">
          <h1 id="position-heading" className="text-[28px] font-semibold leading-tight tracking-[-0.025em] text-ink sm:text-[32px]">
            How much is in your bank account?
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
            Your file shows what you sold and spent, not what&apos;s in the bank. Enter your settled balance at the end of{" "}
            {dayDate(model.asOf)}, the last day in your file. Don&apos;t include card sales that haven&apos;t been deposited yet; Vista adds
            those when they land.
          </p>
          <div className="mt-5 max-w-xs">
            <MoneyField label="Bank balance" value={null} onCommit={onBankBalance} size="lg" allowEmpty placeholder="0" />
          </div>
        </div>
      </section>
    );
  }

  const available = before.available.estimateCents;
  const low = before.downside.minBalance;
  const dip = model.downsideDipCents ?? 0;
  const belowZero = before.downside.firstDateBelowZero;
  const nextBill = model.upcoming[0];
  const lastPending = s.pending[s.pending.length - 1];

  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v)}%`;
  const whatIf = revenueChangePct !== 0 || variableExpenseChangePct !== 0;
  const assumptions: { text: string; warn?: boolean; onClick?: () => void; title?: string }[] = [
    { text: isSample ? "Sample bank balance" : "Bank balance you entered" },
    whatIf
      ? { text: `What-if: sales ${signed(revenueChangePct)}, costs ${signed(variableExpenseChangePct)}`, warn: true }
      : { text: `Weekday sales from the last ${analysis.baseline!.window.days} days` },
    s.pendingTotalCents > 0
      ? { text: `${dollars(s.pendingTotalCents)} in transit, lands ${shortDate(lastPending.expectedDate)}`, onClick: () => onOpenEvidence("deposits"), title: "Card sales not yet deposited" }
      : { text: "Nothing in transit" },
    {
      text: s.lagIsAssumed ? `Deposit delay assumed: ${s.lagDays} days` : `Deposits after ${s.lagDays} day${s.lagDays === 1 ? "" : "s"}`,
      warn: s.lagIsAssumed,
      onClick: () => onOpenEvidence("deposits"),
    },
    model.upcoming.length
      ? { text: `${model.upcoming.length} bills, ${dollars(model.upcomingTotalCents)}`, onClick: () => onView("bills") }
      : { text: "No bills found: add yours", warn: true, onClick: () => onView("bills") },
  ];
  if (s.overdueTotalCents > 0)
    assumptions.push({ text: `${dollars(s.overdueTotalCents)} of sales has no deposit, not counted`, warn: true, onClick: () => onOpenEvidence("deposits") });

  return (
    <section aria-labelledby="position-heading" className="rounded-lg border border-rule bg-surface shadow-panel">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-5 p-5 sm:p-6 lg:grid-cols-[minmax(0,auto)_minmax(0,1fr)] lg:items-end">
        <div>
          <h1 id="position-heading" className="text-ink">
            {available > 0 ? (
              <>
                <span className="block text-[13px] font-medium text-ink-2">You can spend about</span>
                <span className="mt-1 flex items-baseline gap-2">
                  <AnimatedDollars cents={available} className="figure-xl text-[48px] font-semibold leading-none sm:text-[60px]" />
                  <span className="text-[17px] font-medium text-ink-2">today</span>
                </span>
              </>
            ) : (
              <>
                <span className="block text-[13px] font-medium text-ink-2">Available to spend today</span>
                <span className="mt-1 block text-[34px] font-semibold leading-tight tracking-[-0.03em] text-brick sm:text-[40px]">
                  Right now there&apos;s no room to spend
                </span>
              </>
            )}
          </h1>
          <p className="mt-2 max-w-[52ch] text-[13px] leading-relaxed text-ink-2">
            {available > 0 ? (
              <>
                and still keep your {dollars(reserveCents)} reserve through {shortDate(model.horizon.end)}, even if sales run weak. An
                estimate from your history, not a guarantee.
              </>
            ) : (
              <>
                If sales run weak, your balance reaches {dollars(low.cents)} on {shortDate(low.date)}, {low.cents < reserveCents ? "below" : "at"} your{" "}
                {dollars(reserveCents)} reserve.
              </>
            )}
          </p>
        </div>

        {/* The arithmetic, left to right, with the two inputs editable in place. */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-end sm:gap-2 lg:justify-self-end">
          <MoneyField
            label="Bank balance today"
            value={bankBalanceCents}
            onCommit={(c) => c !== null && onBankBalance(c)}
            className="sm:w-[140px]"
          />
          <Op>−</Op>
          <MoneyField label="Reserve to keep" value={reserveCents} onCommit={(c) => c !== null && onReserve(c)} className="sm:w-[128px]" />
          <Op>−</Op>
          <Term label={`Weak-sales dip${dip > 0 ? `, ${shortDate(low.date)}` : ""}`} value={exact(dip)} />
          <Op>=</Op>
          <Term
            label={available > 0 ? "Available" : "Short of reserve"}
            value={available > 0 ? exact(available) : exact(Math.min(0, low.cents - reserveCents))}
            tone={available > 0 ? "pos" : "neg"}
          />
        </div>
      </div>

      {belowZero && (
        <p role="alert" className="flex items-center gap-2 border-t border-brick/20 bg-brick-bg px-5 py-2.5 text-[13px] font-medium text-brick sm:px-6">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          Even before any new spending, cash is projected to go below $0 on {dayDate(belowZero)} if sales run weak.
        </p>
      )}

      <div className="flex items-center gap-y-1.5 overflow-x-auto whitespace-nowrap border-t border-rule bg-paper/60 px-5 py-2.5 text-[12px] sm:flex-wrap sm:px-6">
        <span className="mr-1 shrink-0 font-medium text-ink">Based on</span>
        {assumptions.map((a, i) => {
          const cls = cn(
            "inline-flex shrink-0 items-center gap-1.5",
            a.warn ? "font-medium text-caution" : "text-ink-2",
            a.onClick && "underline decoration-transparent underline-offset-[3px] transition-colors hover:text-ink hover:decoration-ink-3"
          );
          const body = (
            <>
              {a.warn && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-caution" />}
              {a.text}
            </>
          );
          return (
            <span key={i} className="inline-flex shrink-0 items-center">
              {i > 0 && <span aria-hidden className="mx-2 text-rule">|</span>}
              {a.onClick ? (
                <button type="button" onClick={a.onClick} className={cls} title={a.title}>
                  {body}
                </button>
              ) : (
                <span className={cls}>{body}</span>
              )}
            </span>
          );
        })}
        <button
          type="button"
          onClick={() => onOpenEvidence("decision")}
          className="ml-auto shrink-0 pl-4 font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
        >
          How this is calculated
        </button>
      </div>
      {nextBill && <span className="sr-only">Next bill: {billName(nextBill.obligation.label)} on {dayDate(nextBill.date)}</span>}
    </section>
  );
}

function Op({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="hidden pb-2 text-center text-[16px] text-ink-3 sm:block">
      {children}
    </span>
  );
}

function Term({ label, value, tone }: { label: string; value: string; tone?: "pos" | "neg" }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[12px] font-medium text-ink-2">{label}</p>
      <p
        className={cn(
          "num mt-1 flex h-9 items-center rounded-md px-2.5 text-[15px] font-medium",
          tone === "pos" ? "bg-forest-bg text-forest" : tone === "neg" ? "bg-brick-bg text-brick" : "bg-sunk text-ink"
        )}
      >
        {value}
      </p>
    </div>
  );
}
