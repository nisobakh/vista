"use client";

import { useId } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { addDays, type IsoDate } from "@/lib/finance";
import type { Decision, DecisionKind, WorkspaceModel } from "@/lib/workspace/model";
import { dayDate, dollars, shortDate } from "@/lib/workspace/format";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { MoneyField } from "./money-field";
import { PRESETS } from "@/lib/workspace/presets";
import { CashTimeline } from "./cash-timeline";
import { DecisionBriefView } from "./brief";
import type { EvidenceTab } from "./evidence-sheet";
import type { BriefContext } from "@/lib/brief/types";

export { PRESETS } from "@/lib/workspace/presets";

const KIND_NAMES: Record<DecisionKind, string> = {
  equipment: "Equipment",
  repair: "Repair",
  expense: "Business expense",
  owner_draw: "Owner's draw",
};

const VERDICT = {
  fits: { word: "Fits", Icon: CheckCircle2, tone: "text-forest", bg: "bg-forest-bg", bar: "bg-forest" },
  tight: { word: "Tight", Icon: AlertTriangle, tone: "text-caution", bg: "bg-caution-bg", bar: "bg-caution" },
  does_not_fit: { word: "Doesn't fit", Icon: XCircle, tone: "text-brick", bg: "bg-brick-bg", bar: "bg-brick" },
} as const;

function pct(v: number) {
  return v === 0 ? "No change" : `${v > 0 ? "+" : "−"}${Math.abs(v)}%`;
}

const panel = "rounded-lg border border-rule bg-surface shadow-panel";
const fieldCls =
  "mt-1 h-9 w-full rounded-md border border-input bg-surface px-2.5 text-[14px] font-medium text-ink outline-none transition-[border-color,box-shadow] hover:border-ink-3/60 focus:border-ink focus:ring-[3px] focus:ring-ink/10 disabled:opacity-50";

export function DecisionArea({
  model,
  decision,
  revenueChangePct,
  variableExpenseChangePct,
  reserveCents,
  bankBalanceCents,
  onDecision,
  onRevenue,
  onExpense,
  onOpenEvidence,
  briefContext,
}: {
  model: WorkspaceModel;
  briefContext: BriefContext | null;
  decision: Decision | null;
  revenueChangePct: number;
  variableExpenseChangePct: number;
  reserveCents: number;
  bankBalanceCents: number;
  onDecision: (d: Decision | null) => void;
  onRevenue: (v: number) => void;
  onExpense: (v: number) => void;
  onOpenEvidence: (tab?: EvidenceTab) => void;
}) {
  const dateId = useId();
  const kindId = useId();
  const before = model.before!;
  const after = model.after;
  const ev = model.evaluation;
  const alt = model.alternatives;
  const shown = after ?? before;
  const start = model.horizon.start;

  const setDate = (date: IsoDate) => decision && onDecision({ ...decision, date });
  const useAmount = (c: number) => decision && onDecision({ ...decision, amountCents: c });
  const fitsFrom = ev && ev.verdict !== "fits" && alt?.earliestFittingDate && alt.earliestFittingDate !== decision?.date ? alt.earliestFittingDate : null;

  return (
    <section aria-labelledby="decision-heading" className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,400px)] lg:grid-rows-[auto_1fr]">
      {/* Forecast: what the money does. Second on mobile, after the decision it reacts to. */}
      <div className={cn(panel, "order-2 min-w-0 self-start lg:order-1 lg:col-start-1 lg:row-start-1")}>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-rule px-4 py-3 sm:px-5">
          <h2 id="decision-heading" className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
            Cash in the bank, next 30 days
            <span className="ml-2 text-[12px] font-normal text-ink-3">
              {shortDate(model.horizon.start)} – {shortDate(model.horizon.end)} · projection
            </span>
          </h2>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-2" aria-hidden>
            <li className="flex items-center gap-1.5"><span className="h-[2.5px] w-4 rounded bg-ink" />Normal sales</li>
            <li className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dotted border-ink-3" />Weak sales</li>
            {after && <li className="flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-[2px] bg-brand" />Cost of this decision</li>}
            <li className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-ink-2" />Reserve</li>
            {shown.downside.minBalance.cents < reserveCents && (
              <li className="flex items-center gap-1.5 font-medium text-brick"><span className="h-2.5 w-3 rounded-[2px] bg-brick/25" />Under reserve</li>
            )}
          </ul>
        </div>
        <figure className="px-2 pb-1 pt-2 sm:px-3">
          <CashTimeline
            rows={model.chart}
            reserveCents={reserveCents}
            startingBalanceCents={bankBalanceCents}
            asOf={model.asOf}
            showBefore={!!after}
            lowest={shown.downside.minBalance}
            fitsFrom={fitsFrom}
            onPickDate={decision ? setDate : undefined}
          />
          <figcaption className="sr-only">
            Projected bank balance from {dayDate(model.horizon.start)} to {dayDate(model.horizon.end)}. With normal sales it ends at{" "}
            {dollars(shown.baseline.endingBalanceCents)}; with weak sales the lowest point is {dollars(shown.downside.minBalance.cents)} on{" "}
            {dayDate(shown.downside.minBalance.date)}. The full daily table is in “How this is calculated”.
          </figcaption>
        </figure>
        <fieldset className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-4 border-t border-rule px-4 py-4 sm:grid-cols-2 sm:items-end sm:px-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <legend className="sr-only">What if the month goes differently?</legend>
          <WhatIf label="Sales" value={revenueChangePct} min={-50} max={30} onChange={onRevenue} thumbLabel="Change in sales, percent" />
          <WhatIf label="Day-to-day costs" value={variableExpenseChangePct} min={-20} max={50} onChange={onExpense} thumbLabel="Change in day-to-day costs, percent" />
          <div className="flex items-center gap-3 sm:col-span-2 xl:col-span-1 xl:justify-end">
            {revenueChangePct !== 0 || variableExpenseChangePct !== 0 ? (
              <button
                type="button"
                onClick={() => {
                  onRevenue(0);
                  onExpense(0);
                }}
                className="h-8 rounded-md border border-input px-2.5 text-[12px] font-medium text-ink hover:bg-sunk"
              >
                Reset to your recent pattern
              </button>
            ) : (
              <p className="text-[12px] text-ink-3">{decision ? "Click a day on the chart to move the payment." : "What if the month goes differently?"}</p>
            )}
          </div>
        </fieldset>
      </div>

      {/* Simulator: the decision and the verdict, side by side with the chart on desktop. */}
      <div className={cn(panel, "order-1 self-start lg:sticky lg:top-[112px] lg:order-2 lg:col-start-2 lg:row-span-2 lg:row-start-1")}>
        <div className="border-b border-rule px-4 py-3 sm:px-5">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Try a decision before you make it</h2>
          <p className="mt-0.5 text-[12px] text-ink-3">Recalculated on the spot. Nothing leaves your browser.</p>
        </div>
        <div className="space-y-4 px-4 py-4 sm:px-5">
          <fieldset className="min-w-0">
            <legend className="sr-only">Something you&apos;re weighing</legend>
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:mx-0 lg:grid lg:grid-cols-2 lg:overflow-visible lg:px-0 lg:pb-0">
              {PRESETS.map((p) => {
                const selected = decision?.label === p.label && decision.amountCents === p.amountCents;
                return (
                  <button
                    key={p.label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onDecision({ kind: p.kind, label: p.label, amountCents: p.amountCents, date: addDays(start, p.dayOffset) })}
                    className={cn(
                      "group flex min-w-[164px] shrink-0 items-start gap-2.5 rounded-md border px-2.5 py-2 text-left transition-[border-color,box-shadow,background-color] lg:min-w-0",
                      selected ? "border-ink bg-surface shadow-[0_0_0_1px_hsl(var(--ink))]" : "border-rule bg-surface hover:border-ink-3/50 hover:bg-paper"
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border",
                        selected ? "border-ink bg-ink" : "border-input bg-surface group-hover:border-ink-3"
                      )}
                    >
                      {selected && <span className="h-1.5 w-1.5 rounded-full bg-brand" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium leading-snug text-ink">{p.label}</span>
                      <span className="num block text-[12px] text-ink-3">{dollars(p.amountCents)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-2">
            <MoneyField
              label="Amount"
              value={decision?.amountCents ?? null}
              allowEmpty
              onCommit={(c) => {
                if (c === null) return onDecision(null);
                onDecision(
                  decision
                    ? { ...decision, amountCents: c, label: PRESETS.some((p) => p.label === decision.label && p.amountCents !== c) ? `${KIND_NAMES[decision.kind]}` : decision.label }
                    : { kind: "expense", label: "Business expense", amountCents: c, date: addDays(start, 2) }
                );
              }}
            />
            <div className="min-w-0">
              <label htmlFor={dateId} className="block truncate text-[12px] font-medium text-ink-2">
                Pay on
              </label>
              <input
                id={dateId}
                type="date"
                value={decision?.date ?? ""}
                min={model.horizon.start}
                max={model.horizon.end}
                disabled={!decision}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className={cn(fieldCls, "num px-2")}
              />
            </div>

            <div className="col-span-2 min-w-0">
              <label htmlFor={kindId} className="block truncate text-[12px] font-medium text-ink-2">
                Type
              </label>
              <select
                id={kindId}
                value={decision?.kind ?? "equipment"}
                onChange={(e) => {
                  const kind = e.target.value as DecisionKind;
                  onDecision(decision ? { ...decision, kind } : { kind, label: KIND_NAMES[kind], amountCents: 50_000, date: addDays(start, 2) });
                }}
                className={cn(fieldCls, "px-2")}
              >
                {(Object.keys(KIND_NAMES) as DecisionKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_NAMES[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {decision && ev ? (
          <Verdict model={model} decision={decision} reserveCents={reserveCents} onUseAmount={useAmount} onUseDate={setDate} onOpenEvidence={onOpenEvidence} />
        ) : (
          <p className="border-t border-rule px-4 py-4 text-[13px] text-ink-2 sm:px-5">
            {decision
              ? `Pick a payment date between ${shortDate(model.horizon.start)} and ${shortDate(model.horizon.end)}.`
              : "Choose something above to see whether it fits. The chart shows your next 30 days as things stand."}
          </p>
        )}
      </div>

      {briefContext && (
        <div className={cn(panel, "order-3 self-start px-4 py-4 sm:px-5 lg:col-start-1 lg:row-start-2")}>
          <DecisionBriefView
            ctx={briefContext}
            onOpenEvidence={(tab) => onOpenEvidence(tab)}
            onAlternative={(id) => {
              if (!alt) return;
              if (id === "reduce_to_max" && alt.maxFittingAmountCents > 0) useAmount(alt.maxFittingAmountCents);
              if (id === "move_to_earliest" && alt.earliestFittingDate) setDate(alt.earliestFittingDate);
            }}
          />
        </div>
      )}
    </section>
  );
}

function WhatIf({
  label,
  value,
  min,
  max,
  onChange,
  thumbLabel,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  thumbLabel: string;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 whitespace-nowrap text-[12px]">
        <span className="font-medium text-ink-2">{label}</span>
        <span className={cn("num rounded-[4px] px-1.5 py-0.5 font-semibold", value === 0 ? "text-ink-3" : value < 0 === (label === "Sales") ? "bg-brick-bg text-brick" : "bg-forest-bg text-forest")}>
          {pct(value)}
        </span>
      </div>
      <div className="relative mt-2.5">
        {/* Zero mark: your recent pattern. */}
        <span aria-hidden className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-ink-3/60" style={{ left: `${((0 - min) / (max - min)) * 100}%` }} />
        <Slider min={min} max={max} step={5} value={[value]} onValueChange={([v]) => onChange(v)} thumbLabel={thumbLabel} />
      </div>
    </div>
  );
}

/** Plain-language reason, with the engine's figures and formatted dates. */
function verdictSentence(ev: NonNullable<WorkspaceModel["evaluation"]>, reserveCents: number, end: IsoDate): string {
  const r = dollars(reserveCents);
  if (ev.verdict === "fits") {
    return `Your balance stays above your ${r} reserve every day through ${shortDate(end)}, even if sales run weak. The closest it gets is ${dollars(ev.downside.minBalance.cents)} on ${shortDate(ev.downside.minBalance.date)}.`;
  }
  if (ev.verdict === "tight") {
    return `With normal sales you stay above your ${r} reserve. If sales run weak you'd dip to ${dollars(ev.downside.minBalance.cents)} on ${shortDate(ev.downside.minBalance.date)}, ${dollars(-ev.downsideHeadroomCents)} under it.`;
  }
  return `Even with normal sales your balance would drop to ${dollars(ev.baseline.minBalance.cents)} on ${shortDate(ev.baseline.minBalance.date)}, ${dollars(-ev.baselineHeadroomCents)} under your ${r} reserve.`;
}

function Verdict({
  model,
  decision,
  reserveCents,
  onUseAmount,
  onUseDate,
  onOpenEvidence,
}: {
  model: WorkspaceModel;
  decision: Decision;
  reserveCents: number;
  onUseAmount: (c: number) => void;
  onUseDate: (d: IsoDate) => void;
  onOpenEvidence: (tab?: EvidenceTab) => void;
}) {
  const ev = model.evaluation!;
  const alt = model.alternatives!;
  const before = model.before!;
  const after = model.after!;
  const v = VERDICT[ev.verdict];
  const belowZero = after.downside.firstDateBelowZero;
  const rows: { label: string; before: number; after: number; note?: string; floor?: number }[] = [
    { label: "Available to spend today", before: before.available.estimateCents, after: after.available.estimateCents, floor: 0 },
    {
      label: "Lowest balance, weak sales",
      before: before.downside.minBalance.cents,
      after: after.downside.minBalance.cents,
      note: shortDate(after.downside.minBalance.date),
      floor: reserveCents,
    },
    { label: `On ${shortDate(model.horizon.end)}, normal sales`, before: before.baseline.endingBalanceCents, after: after.baseline.endingBalanceCents, floor: 0 },
  ];

  return (
    <div className="border-t border-rule">
      <div aria-live="polite" className={cn("relative px-4 py-3.5 sm:px-5", v.bg)}>
        <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px]", v.bar)} />
        <p className={cn("flex items-center gap-2 text-[22px] font-semibold leading-none tracking-[-0.02em]", v.tone)}>
          <v.Icon className="h-5 w-5" aria-hidden />
          {v.word}
        </p>
        <p className="num mt-1.5 text-[13px] font-medium text-ink">
          {decision.label} · {dollars(decision.amountCents)} on {dayDate(decision.date)}
        </p>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{verdictSentence(ev, reserveCents, model.horizon.end)}</p>
        {belowZero && (
          <p className="mt-2 flex items-center gap-1.5 text-[13px] font-semibold text-brick">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Cash goes below $0 on {dayDate(belowZero)} if sales run weak.
          </p>
        )}
      </div>

      <table className="num w-full text-[13px]">
        <caption className="sr-only">Before and after this decision</caption>
        <thead>
          <tr className="border-y border-rule bg-paper text-left text-[11px] font-medium uppercase tracking-[0.04em] text-ink-3">
            <th scope="col" className="px-4 py-1.5 font-medium sm:px-5">Reserve {dollars(reserveCents)}</th>
            <th scope="col" className="py-1.5 pr-3 text-right font-medium">Before</th>
            <th scope="col" className="py-1.5 pr-4 text-right font-medium sm:pr-5">After</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-rule last:border-b-0">
              <th scope="row" className="px-4 py-2 text-left font-normal text-ink-2 sm:px-5">
                {r.label}
                {r.note && <span className="text-ink-3"> · {r.note}</span>}
              </th>
              <td className="py-2 pr-3 text-right text-ink-3">{dollars(r.before)}</td>
              <td className={cn("py-2 pr-4 text-right font-semibold sm:pr-5", r.after < (r.floor ?? 0) ? "text-brick" : "text-ink")}>{dollars(r.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="space-y-2 border-t border-rule px-4 py-3.5 text-[13px] text-ink-2 sm:px-5">
        {ev.verdict !== "fits" && (
          <>
            <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-ink-3">Options Vista checked</p>
            {alt.maxFittingAmountCents > 0 ? (
              <Option
                text={<>Up to <b className="font-semibold text-ink">{dollars(alt.maxFittingAmountCents)}</b> fits on {shortDate(decision.date)}, even if sales run weak.</>}
                action={`Try ${dollars(alt.maxFittingAmountCents)}`}
                onClick={() => onUseAmount(alt.maxFittingAmountCents)}
              />
            ) : (
              <p>No amount fits on {shortDate(decision.date)} without dipping below your reserve if sales run weak.</p>
            )}
            {alt.earliestFittingDate ? (
              <Option
                text={<>The full {dollars(decision.amountCents)} fits from <b className="font-semibold text-ink">{dayDate(alt.earliestFittingDate)}</b>.</>}
                action="Move it there"
                onClick={() => onUseDate(alt.earliestFittingDate!)}
              />
            ) : (
              <p>The full amount doesn&apos;t fit on any day in the next 30 if sales run weak.</p>
            )}
          </>
        )}
        <button
          type="button"
          onClick={() => onOpenEvidence("decision")}
          className="inline-flex items-center gap-1 font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
        >
          Why Vista says this
        </button>
      </div>
    </div>
  );
}

function Option({ text, action, onClick }: { text: React.ReactNode; action: string; onClick: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-rule px-2.5 py-2">
      <p className="min-w-0 leading-snug">{text}</p>
      <button
        type="button"
        onClick={onClick}
        className="inline-flex shrink-0 items-center gap-1 rounded-[5px] bg-ink px-2.5 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-ink/85"
      >
        {action}
        <ArrowRight className="h-3 w-3" aria-hidden />
      </button>
    </div>
  );
}
