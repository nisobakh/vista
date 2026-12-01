"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { addDays, analyzeLedger, type LedgerAnalysis, type ScheduledObligation } from "@/lib/finance";
import { buildWorkspace, suggestReserve, type Decision } from "@/lib/workspace/model";
import { buildBriefContext } from "@/lib/brief/context";
import { cn } from "@/lib/utils";
import { yearDate } from "@/lib/workspace/format";
import { Position } from "./position";
import { Bills } from "./bills";
import { DecisionArea, PRESETS } from "./decision";
import { EvidenceSheet, type EvidenceTab } from "./evidence-sheet";
import { DataHealth } from "./data-health";
import { Transactions, type TxFilter } from "./transactions";

export interface Dataset {
  text: string;
  source: "sample" | "upload";
  name: string;
}

/** Sample-only assumptions, shown as such in the UI. $4,100 comes from Vista's merchant interviews. */
const SAMPLE_BANK_BALANCE = 410_000;
const SAMPLE_RESERVE = 100_000;

type View = "plan" | "bills" | "transactions" | "data";

export function Workspace({ dataset, initialAnalysis }: { dataset: Dataset; initialAnalysis: LedgerAnalysis }) {
  const isSample = dataset.source === "sample";
  const [excludeDuplicates, setExcludeDuplicates] = useState(false);
  const analysis = useMemo(
    () => (excludeDuplicates ? analyzeLedger(dataset.text, { duplicatePolicy: "exclude" }) : initialAnalysis),
    [excludeDuplicates, dataset.text, initialAnalysis]
  );

  const [bank, setBank] = useState<number | null>(isSample ? SAMPLE_BANK_BALANCE : null);
  const [reserve, setReserve] = useState<number>(() =>
    isSample ? SAMPLE_RESERVE : suggestReserve(initialAnalysis, initialAnalysis.detectedObligations)
  );
  const [manual, setManual] = useState<ScheduledObligation[]>([]);
  const [disabled, setDisabled] = useState<string[]>([]);
  const [revenuePct, setRevenuePct] = useState(0);
  const [expensePct, setExpensePct] = useState(0);
  const start = addDays(initialAnalysis.baseline!.asOf, 1);
  const [decision, setDecision] = useState<Decision | null>(() => {
    if (!isSample) return null;
    const p = PRESETS[0];
    return { kind: p.kind, label: p.label, amountCents: p.amountCents, date: addDays(start, p.dayOffset) };
  });
  const [view, setView] = useState<View>("plan");
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceTab, setEvidenceTab] = useState<EvidenceTab>("decision");
  const [txFilter, setTxFilter] = useState<TxFilter>("all");

  const model = useMemo(
    () =>
      buildWorkspace(analysis, {
        bankBalanceCents: bank,
        reserveCents: reserve,
        manualObligations: manual,
        disabledObligationIds: disabled,
        revenueChangePct: revenuePct,
        variableExpenseChangePct: expensePct,
        decision,
      }),
    [analysis, bank, reserve, manual, disabled, revenuePct, expensePct, decision]
  );

  const briefContext = useMemo(
    () =>
      buildBriefContext(model, analysis, decision, {
        reserveCents: reserve,
        bankBalanceCents: bank,
        revenueChangePct: revenuePct,
        variableExpenseChangePct: expensePct,
        isSample,
      }),
    [model, analysis, decision, reserve, bank, revenuePct, expensePct, isSample]
  );

  const openEvidence = (tab: EvidenceTab = "decision") => {
    setEvidenceTab(tab);
    setEvidenceOpen(true);
  };

  const range = analysis.ingest.stats.dateRange;
  const history = range ? `${yearDate(range.start)} – ${yearDate(range.end)}` : "";
  const flagged = analysis.ingest.issues.filter((i) => i.code === "duplicate_row").length + analysis.ingest.stats.invalidRows;
  const views: { id: View; label: string; count?: number; warn?: boolean }[] = [
    { id: "plan", label: "Plan" },
    { id: "bills", label: "Bills", count: model.upcoming.length },
    { id: "transactions", label: "Transactions", count: analysis.ingest.transactions.length },
    { id: "data", label: "Data check", count: flagged || undefined, warn: flagged > 0 },
  ];

  return (
    <div className="min-h-screen bg-paper">
      <header className="sticky top-0 z-30 bg-ink text-white">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 text-[16px] font-semibold tracking-[-0.02em]">
            <span aria-hidden className="grid h-6 w-6 place-items-center rounded-[5px] bg-brand text-[13px] font-bold text-ink">
              V
            </span>
            Vista
          </Link>
          <span aria-hidden className="hidden h-5 w-px bg-white/15 sm:block" />
          <p className="min-w-0 flex-1 truncate text-[13px] text-white/70">
            {isSample ? (
              <>
                <span className="hidden sm:inline">
                  <span className="text-white">Maria&apos;s Tacos</span> · food truck, Austin{" "}
                </span>
                <span className="ml-1 rounded-[4px] bg-white/10 px-1.5 py-0.5 text-[11px] font-medium text-white/80">
                  <span className="sm:hidden">Sample data</span>
                  <span className="hidden sm:inline">sample data, not a real business</span>
                </span>
                <span className="ml-2 hidden text-[12px] text-white/60 lg:inline">Synthetic history {history}</span>
              </>
            ) : (
              <>
                <span className="text-white">{dataset.name}</span> · your file, processed only in this browser
                <span className="ml-2 hidden text-[12px] text-white/60 lg:inline">History {history}</span>
              </>
            )}
          </p>
          <Link href="/methodology" className="hidden text-[13px] text-white/70 transition-colors hover:text-white md:inline">
            How it works
          </Link>
          <Link
            href="/onboard?step=upload"
            className="shrink-0 rounded-md bg-brand px-3 py-1.5 text-[13px] font-semibold text-ink transition-[filter] hover:brightness-95"
          >
            {isSample ? "Use your own file" : "Upload a different file"}
          </Link>
        </div>
        {model.before && bank !== null && (
          <nav aria-label="Workspace views" className="mx-auto max-w-[1440px] px-4 sm:px-6">
            <div role="tablist" className="-mb-px flex gap-1 overflow-x-auto">
              {views.map((v) => (
                <button
                  key={v.id}
                  role="tab"
                  type="button"
                  aria-selected={view === v.id}
                  aria-controls={`view-${v.id}`}
                  onClick={() => setView(v.id)}
                  className={cn(
                    "relative flex shrink-0 items-center gap-1.5 px-2.5 pb-2.5 pt-1 text-[13px] font-medium sm:px-3",
                    view === v.id ? "text-white" : "text-white/60 hover:text-white/90"
                  )}
                >
                  {v.label}
                  {v.count !== undefined && (
                    <span
                      className={cn(
                        "num rounded-[4px] px-1 text-[11px]",
                        v.warn ? "bg-caution text-white" : view === v.id ? "bg-white/15 text-white" : "bg-white/10 text-white/60"
                      )}
                    >
                      {v.count}
                    </span>
                  )}
                  <span
                    aria-hidden
                    className={cn("absolute inset-x-2 bottom-0 h-[3px] rounded-t-sm bg-brand", view === v.id ? "opacity-100" : "opacity-0")}
                  />
                </button>
              ))}
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-[1440px] px-4 pb-16 pt-5 sm:px-6 sm:pt-6">
        {view === "plan" || !model.before || bank === null ? (
          <div id="view-plan" role={model.before ? "tabpanel" : undefined} className="space-y-4 sm:space-y-5">
            <Position
              model={model}
              analysis={analysis}
              bankBalanceCents={bank}
              reserveCents={reserve}
              isSample={isSample}
              revenueChangePct={revenuePct}
              variableExpenseChangePct={expensePct}
              onBankBalance={setBank}
              onReserve={setReserve}
              onOpenEvidence={openEvidence}
              onView={setView}
            />
            {model.before && bank !== null && (
              <DecisionArea
                model={model}
                decision={decision}
                revenueChangePct={revenuePct}
                variableExpenseChangePct={expensePct}
                reserveCents={reserve}
                bankBalanceCents={bank}
                onDecision={setDecision}
                onRevenue={setRevenuePct}
                onExpense={setExpensePct}
                onOpenEvidence={(tab) => openEvidence(tab ?? "decision")}
                briefContext={briefContext}
              />
            )}
          </div>
        ) : view === "bills" ? (
          <div id="view-bills" role="tabpanel" className="max-w-[760px] rounded-lg border border-rule bg-surface p-5 shadow-panel sm:p-6">
            <Bills
              model={model}
              detected={analysis.detectedObligations}
              disabledIds={disabled}
              onToggleDetected={(id) => setDisabled((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]))}
              onAdd={(o) => setManual((m) => [...m, o])}
              onRemove={(id) => setManual((m) => m.filter((x) => x.id !== id))}
            />
          </div>
        ) : view === "transactions" ? (
          <div id="view-transactions" role="tabpanel" className="rounded-lg border border-rule bg-surface p-5 shadow-panel sm:p-6">
            <Transactions transactions={analysis.ingest.transactions} filter={txFilter} onFilter={setTxFilter} />
          </div>
        ) : (
          <div id="view-data" role="tabpanel" className="max-w-[880px] rounded-lg border border-rule bg-surface p-5 shadow-panel sm:p-6">
            <DataHealth
              analysis={analysis}
              excludeDuplicates={excludeDuplicates}
              onExcludeDuplicates={setExcludeDuplicates}
              onShowFlagged={() => {
                setTxFilter("flagged");
                setView("transactions");
              }}
            />
          </div>
        )}

        <footer className="mt-10 border-t border-rule pt-5 text-[12px] leading-relaxed text-ink-3">
          <p className="max-w-[90ch]">
            Vista projects cash from your own recent pattern using fixed rules you can inspect in{" "}
            <button
              type="button"
              className="font-medium text-ink-2 underline decoration-rule underline-offset-[3px] hover:decoration-ink-2"
              onClick={() => openEvidence("limits")}
              disabled={!model.before}
            >
              How this is calculated
            </button>
            . It&apos;s a planning estimate, not a guarantee or financial advice.
            {isSample &&
              " Maria's Tacos is synthetic sample data. Vista itself was shaped by interviews with five food truck owners in Bastrop and Austin, TX."}
          </p>
        </footer>
      </main>

      {model.before && bank !== null && (
        <EvidenceSheet
          open={evidenceOpen}
          onOpenChange={setEvidenceOpen}
          tab={evidenceTab}
          onTab={setEvidenceTab}
          model={model}
          analysis={analysis}
          decision={model.evaluation ? decision : null}
          bankBalanceCents={bank}
          reserveCents={reserve}
          revenueChangePct={revenuePct}
          variableExpenseChangePct={expensePct}
        />
      )}
    </div>
  );
}
