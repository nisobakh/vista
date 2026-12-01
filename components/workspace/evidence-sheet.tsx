"use client";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { LedgerAnalysis, Transaction } from "@/lib/finance";
import type { Decision, WorkspaceModel } from "@/lib/workspace/model";
import { dayDate, dollars, exact, shortDate } from "@/lib/workspace/format";

export type EvidenceTab = "decision" | "bills" | "sales" | "deposits" | "limits";

function Row({ label, value, strong }: { label: React.ReactNode; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 border-b border-rule py-1.5 ${strong ? "font-medium text-ink" : "text-ink-2"}`}>
      <dt>{label}</dt>
      <dd className="num text-right text-ink">{value}</dd>
    </div>
  );
}

function RowIds({ ids, byId }: { ids: string[]; byId: Map<string, Transaction> }) {
  return (
    <ul className="mt-1.5 space-y-0.5 text-[12px]">
      {ids.map((id) => {
        const t = byId.get(id);
        return (
          <li key={id} className="num flex gap-3 text-ink-3">
            <span className="w-14 font-mono">{id}</span>
            <span className="w-16">{t ? shortDate(t.date) : ""}</span>
            <span className="flex-1 truncate">{t?.description}</span>
            <span className="text-ink-2">{t ? exact(t.amountCents) : ""}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function EvidenceSheet({
  open,
  onOpenChange,
  tab,
  onTab,
  model,
  analysis,
  decision,
  bankBalanceCents,
  reserveCents,
  revenueChangePct,
  variableExpenseChangePct,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tab: EvidenceTab;
  onTab: (t: EvidenceTab) => void;
  model: WorkspaceModel;
  analysis: LedgerAnalysis;
  decision: Decision | null;
  bankBalanceCents: number;
  reserveCents: number;
  revenueChangePct: number;
  variableExpenseChangePct: number;
}) {
  const b = analysis.baseline!;
  const s = analysis.settlement!;
  const byId = new Map(analysis.ingest.transactions.map((t) => [t.id, t]));
  const scen = model.after ?? model.before!;
  const t = scen.downside.totals;
  const tb = scen.baseline.totals;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto border-l border-rule bg-surface p-0 sm:max-w-[600px]">
        <SheetHeader className="px-6 pb-3 pt-6 text-left">
          <SheetTitle className="text-[18px] font-semibold tracking-[-0.015em] text-ink">How this is calculated</SheetTitle>
          <SheetDescription className="text-[14px] leading-relaxed text-ink-2">
            Every figure comes from your file and the numbers you entered, using fixed rules. No AI is involved. Row numbers point to
            lines in your file.
          </SheetDescription>
        </SheetHeader>
        <Tabs value={tab} onValueChange={(v) => onTab(v as EvidenceTab)} className="px-6 pb-10 pt-0">
          <TabsList className="sticky top-0 z-10 -mx-6 flex h-auto w-[calc(100%+3rem)] justify-start gap-0 overflow-x-auto rounded-none border-b border-rule bg-surface p-0 px-4">
            {(
              [
                ["decision", "The numbers"],
                ["bills", "Bills"],
                ["sales", "Sales pattern"],
                ["deposits", "Deposits"],
                ["limits", "Limits"],
              ] as const
            ).map(([v, l]) => (
              <TabsTrigger
                key={v}
                value={v}
                className="shrink-0 rounded-none border-b-2 border-transparent bg-transparent px-2.5 pb-2.5 pt-3 text-[13px] font-medium text-ink-3 hover:text-ink data-[state=active]:border-ink data-[state=active]:bg-transparent data-[state=active]:text-ink data-[state=active]:shadow-none"
              >
                {l}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="decision" className="mt-5 space-y-6 text-[14px]">
            <div>
              <h3 className="font-medium text-ink">Your inputs</h3>
              <dl className="mt-1">
                <Row label="Bank balance (you entered)" value={exact(bankBalanceCents)} />
                <Row label="Reserve (you entered)" value={exact(reserveCents)} />
                <Row label="Sales assumption" value={revenueChangePct === 0 ? "Recent pattern" : `${revenueChangePct > 0 ? "+" : ""}${revenueChangePct}%`} />
                <Row label="Day-to-day costs assumption" value={variableExpenseChangePct === 0 ? "Recent pattern" : `${variableExpenseChangePct > 0 ? "+" : ""}${variableExpenseChangePct}%`} />
                {decision && <Row label={`${decision.label}, ${dayDate(decision.date)}`} value={`−${exact(decision.amountCents)}`} />}
              </dl>
            </div>
            <div>
              <h3 className="font-medium text-ink">Next 30 days if sales run weak ({shortDate(model.horizon.start)}–{shortDate(model.horizon.end)})</h3>
              <dl className="mt-1">
                <Row label="Starting bank balance" value={exact(bankBalanceCents)} />
                <Row label={`Card deposits (sales − fees, ${s.lagDays}-day delay, incl. ${dollars(s.pendingTotalCents)} in transit)`} value={exact(t.depositsCents, { signed: true })} />
                <Row label="Refunds" value={exact(t.refundsCents)} />
                <Row label="Day-to-day costs" value={exact(t.variableExpensesCents)} />
                <Row label="Bills" value={exact(t.scheduledCents)} />
                {t.purchasesCents !== 0 && <Row label="This decision" value={exact(t.purchasesCents)} />}
                <Row label={`Balance on ${shortDate(model.horizon.end)}`} value={exact(scen.downside.endingBalanceCents)} strong />
                <Row label={`Lowest point, ${dayDate(scen.downside.minBalance.date)}`} value={exact(scen.downside.minBalance.cents)} strong />
              </dl>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-3">
                With normal sales: deposits {exact(tb.depositsCents)}, ending {exact(scen.baseline.endingBalanceCents)}, lowest{" "}
                {exact(scen.baseline.minBalance.cents)} on {shortDate(scen.baseline.minBalance.date)}.
                {scen.downside.inTransitAtEndCents > 0 && ` ${dollars(scen.downside.inTransitAtEndCents)} of late sales would still be in transit at the end.`}
              </p>
            </div>
            <div>
              <h3 className="font-medium text-ink">The rule</h3>
              <p className="mt-1 leading-relaxed text-ink-2">
                Available to spend = lowest projected balance (weak sales) − reserve = {exact(scen.downside.minBalance.cents)} − {exact(reserveCents)}
                {" "}= {exact(scen.downside.minBalance.cents - reserveCents)}
                {scen.downside.minBalance.cents < reserveCents ? ", so nothing is available to spend." : "."} A decision <b className="font-medium text-forest">fits</b> if
                the balance stays at or above the reserve every day even with weak sales; it&apos;s <b className="font-medium text-caution">tight</b> if
                it only stays above with normal sales; it <b className="font-medium text-brick">doesn&apos;t fit</b> if it dips below either way.
              </p>
            </div>
            <div>
              <h3 className="font-medium text-ink">Day by day</h3>
              <table className="num mt-2 w-full text-[12px]">
                <thead>
                  <tr className="border-b border-rule text-left text-ink-3">
                    <th scope="col" className="py-1 font-medium">Day</th>
                    <th scope="col" className="py-1 text-right font-medium">Normal</th>
                    <th scope="col" className="py-1 text-right font-medium">Weak</th>
                    <th scope="col" className="py-1 pl-3 font-medium">Events</th>
                  </tr>
                </thead>
                <tbody>
                  {model.chart.map((r) => (
                    <tr key={r.date} className="border-b border-rule/60">
                      <td className="py-1 text-ink-2">{dayDate(r.date)}</td>
                      <td className="py-1 text-right text-ink">{dollars(r.baseline)}</td>
                      <td className={`py-1 text-right ${r.downside < reserveCents ? "text-brick" : "text-ink"}`}>{dollars(r.downside)}</td>
                      <td className="truncate py-1 pl-3 text-ink-3">
                        {[...r.bills.map((x) => x.label), ...(r.purchase ? [r.purchase.label] : [])].join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="bills" className="mt-5 space-y-5 text-[14px]">
            <p className="leading-relaxed text-ink-2">
              A bill counts as repeating when the same description shows up once a month for at least two months, within 3 days of the
              same date, at amounts within 10% of each other. Vista uses the middle amount.
            </p>
            {analysis.detectedObligations.length === 0 && <p className="text-ink-2">None found in this file.</p>}
            {analysis.detectedObligations.map((o) => (
              <div key={o.id}>
                <p className="flex justify-between font-medium text-ink">
                  <span>{o.label}</span>
                  <span className="num">
                    {exact(o.amountCents)} · day {o.schedule.kind === "monthly" ? o.schedule.dayOfMonth : ""}
                  </span>
                </p>
                <RowIds ids={o.evidenceIds} byId={byId} />
              </div>
            ))}
            {model.activeObligations.some((o) => o.source === "manual") && (
              <div>
                <p className="font-medium text-ink">You added</p>
                <ul className="mt-1 text-ink-2">
                  {model.activeObligations
                    .filter((o) => o.source === "manual")
                    .map((o) => (
                      <li key={o.id} className="num flex justify-between">
                        <span>
                          {o.label}, {o.schedule.kind === "once" ? shortDate(o.schedule.date) : ""}
                        </span>
                        <span>{exact(o.amountCents)}</span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </TabsContent>

          <TabsContent value="sales" className="mt-5 space-y-5 text-[14px]">
            <p className="leading-relaxed text-ink-2">
              From {dayDate(b.window.start)} to {dayDate(b.window.end)} ({b.window.days} days). Days with no sales count as $0. “Weak” is the
              lower of the average and a below-typical day (25th percentile) for that weekday. It&apos;s a scenario, not a probability.
            </p>
            <table className="num w-full text-[13px]">
              <thead>
                <tr className="border-b border-rule text-left text-ink-3">
                  <th scope="col" className="py-1.5 font-medium">Weekday</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Days seen</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Average</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Weak</th>
                </tr>
              </thead>
              <tbody>
                {[1, 2, 3, 4, 5, 6, 0].map((i) => {
                  const w = b.weekdays[i];
                  return (
                    <tr key={w.name} className="border-b border-rule/60">
                      <td className="py-1.5 text-ink">{w.name}</td>
                      <td className="py-1.5 text-right text-ink-3">{w.observedDays}</td>
                      <td className="py-1.5 text-right text-ink">{exact(w.meanGrossSalesCents)}</td>
                      <td className="py-1.5 text-right text-brick">{exact(w.p25GrossSalesCents)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <dl>
              <Row label={`Processing fees (${b.evidence.feeIds.length} rows)`} value={`${(b.feeRate * 100).toFixed(2)}% of sales`} />
              <Row label={`Refunds (${b.evidence.refundIds.length} rows)`} value={`${(b.refundRate * 100).toFixed(2)}% of sales`} />
              <Row label={`Day-to-day costs (${b.evidence.variableExpenseIds.length} rows, excluding repeating bills)`} value={`${exact(Math.round(b.variableExpensePerDayCents))}/day`} />
            </dl>
          </TabsContent>

          <TabsContent value="deposits" className="mt-5 space-y-4 text-[14px]">
            <p className="leading-relaxed text-ink-2">{s.explanation}</p>
            {Object.keys(s.lagDistribution).length > 0 && (
              <dl>
                {Object.entries(s.lagDistribution).map(([lag, n]) => (
                  <Row key={lag} label={`Sale days deposited after ${lag} day${lag === "1" ? "" : "s"}`} value={n} />
                ))}
              </dl>
            )}
            <div>
              <h3 className="font-medium text-ink">In transit at the end of your file</h3>
              {s.pending.length === 0 ? (
                <p className="mt-1 text-ink-2">None counted.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {s.pending.map((p) => (
                    <li key={p.saleDate} className="num flex justify-between text-ink-2">
                      <span>
                        Sales of {shortDate(p.saleDate)} → expected {shortDate(p.expectedDate)}{" "}
                        <span className="font-mono text-[12px] text-ink-3">{p.evidenceIds.join(", ")}</span>
                      </span>
                      <span className="text-ink">{exact(p.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {s.overdue.length > 0 && (
                <p className="mt-2 text-[13px] text-caution">
                  {exact(s.overdueTotalCents)} of sales from {s.overdue.length} day(s) has no matching deposit and is not counted.
                </p>
              )}
            </div>
          </TabsContent>

          <TabsContent value="limits" className="mt-5 text-[14px]">
            <ul className="list-disc space-y-2 pl-5 leading-relaxed text-ink-2 marker:text-ink-3">
              <li>Projections repeat your recent weekly pattern. Holidays, weather, events and seasons aren&apos;t modelled.</li>
              <li>“Weak sales” is one plausible bad month built from your own slower days. It&apos;s not a worst case or a probability.</li>
              <li>Vista only sees what&apos;s in your file. Rent, payroll or loans paid from another account are missing unless you add them as bills.</li>
              <li>
                Card deposits are assumed to arrive {s.lagDays} day{s.lagDays === 1 ? "" : "s"} after the sale
                {s.lagIsAssumed ? " (an assumption: your file didn't show it)" : " (measured from your payouts)"}. Weekend batching isn&apos;t modelled day by day.
              </li>
              <li>Your bank balance is what you entered. Vista doesn&apos;t connect to your bank.</li>
              <li>This is a planning estimate, not financial, tax or lending advice.</li>
            </ul>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
