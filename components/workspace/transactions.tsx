"use client";

import { forwardRef, useMemo, useState } from "react";
import type { Classification, Transaction } from "@/lib/finance";
import { exact, shortDate } from "@/lib/workspace/format";
import { cn } from "@/lib/utils";

export type TxFilter = "all" | "sales" | "costs" | "fees" | "transfers" | "flagged";

const FILTERS: { id: TxFilter; label: string; match: (t: Transaction) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "sales", label: "Sales", match: (t) => t.classification === "revenue" },
  { id: "costs", label: "Costs", match: (t) => t.classification === "operating_expense" },
  { id: "fees", label: "Fees & refunds", match: (t) => t.classification === "processing_fee" || t.classification === "refund" },
  { id: "transfers", label: "Payouts (not income)", match: (t) => t.classification === "transfer" },
  { id: "flagged", label: "Flagged", match: (t) => t.duplicateOfRow !== undefined },
];

const KIND: Record<Classification, string> = {
  revenue: "Sale",
  refund: "Refund",
  processing_fee: "Fee",
  operating_expense: "Cost",
  transfer: "Payout",
};

const PAGE = 25;

export const Transactions = forwardRef<HTMLElement, { transactions: Transaction[]; filter: TxFilter; onFilter: (f: TxFilter) => void }>(
  function Transactions({ transactions, filter, onFilter }, ref) {
    const [limit, setLimit] = useState(PAGE);
    const rows = useMemo(() => {
      const f = FILTERS.find((x) => x.id === filter)!;
      return transactions.filter(f.match).slice().reverse();
    }, [transactions, filter]);

    return (
      <section ref={ref} aria-labelledby="tx-heading" className="scroll-mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="tx-heading" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
            Transactions
          </h2>
          <p className="text-[13px] text-ink-3">Newest first · row numbers match your file</p>
        </div>
        <div role="group" aria-label="Filter transactions" className="mt-3 flex flex-wrap gap-1">
          {FILTERS.map((f) => {
            const count = transactions.filter(f.match).length;
            if (f.id === "flagged" && count === 0) return null;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => {
                  onFilter(f.id);
                  setLimit(PAGE);
                }}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[13px]",
                  filter === f.id ? "bg-ink text-white" : "text-ink-2 hover:bg-sunk"
                )}
              >
                {f.label} <span className={cn("num", filter === f.id ? "text-white/70" : "text-ink-3")}>{count}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="num w-full min-w-[560px] text-[14px]">
            <thead>
              <tr className="border-b border-rule text-left text-[12px] text-ink-3">
                <th scope="col" className="py-2 pr-3 font-medium">Date</th>
                <th scope="col" className="py-2 pr-3 font-medium">Description</th>
                <th scope="col" className="py-2 pr-3 font-medium">Kind</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Amount</th>
                <th scope="col" className="py-2 text-right font-medium">Row</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((t) => (
                <tr key={t.id} className="border-b border-rule/70">
                  <td className="py-2 pr-3 text-ink-2">{shortDate(t.date)}</td>
                  <td className="max-w-[280px] truncate py-2 pr-3 text-ink">
                    {t.description || t.category}
                    {t.duplicateOfRow !== undefined && <span className="ml-2 text-[12px] text-caution">same as row {t.duplicateOfRow}</span>}
                  </td>
                  <td className="py-2 pr-3 text-ink-3">{KIND[t.classification]}</td>
                  <td
                    className={cn(
                      "py-2 pr-3 text-right",
                      t.classification === "transfer" ? "text-ink-3 line-through decoration-ink-3/50" : t.amountCents > 0 ? "text-forest" : "text-ink"
                    )}
                    title={t.classification === "transfer" ? "Not counted as income" : undefined}
                  >
                    {exact(t.amountCents, { signed: true })}
                  </td>
                  <td className="py-2 text-right font-mono text-[12px] text-ink-3">{t.rowNumber}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > limit && (
          <button
            type="button"
            onClick={() => setLimit((l) => l + PAGE * 4)}
            className="mt-3 text-[14px] font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
          >
            Show more ({rows.length - limit} left)
          </button>
        )}
        {rows.length === 0 && <p className="mt-3 text-[14px] text-ink-2">Nothing in this view.</p>}
      </section>
    );
  }
);
