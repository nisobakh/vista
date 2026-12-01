import fs from "node:fs";
import path from "node:path";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { addDays, analyzeLedger } from "@/lib/finance";
import { buildWorkspace } from "@/lib/workspace/model";
import { PRESETS } from "@/lib/workspace/presets";
import { dayDate, dollars, shortDate, yearDate } from "@/lib/workspace/format";
import { SiteFooter, SiteHeader } from "@/components/site/site-header";

/**
 * Landing page. Every figure here is computed at build time by the same
 * engine the workspace uses, on the synthetic sample, with the demo's
 * assumptions ($4,100 in the bank, $1,000 reserve). Nothing is typed in by hand.
 */
function sampleFigures() {
  const text = fs.readFileSync(path.join(process.cwd(), "public", "maria_transactions.csv"), "utf8");
  const analysis = analyzeLedger(text);
  const start = addDays(analysis.baseline!.asOf, 1);
  const fryer = PRESETS[1];
  const decision = { kind: fryer.kind, label: fryer.label, amountCents: fryer.amountCents, date: addDays(start, fryer.dayOffset) };
  const inputs = {
    bankBalanceCents: 410_000,
    reserveCents: 100_000,
    manualObligations: [],
    disabledObligationIds: [],
    revenueChangePct: 0,
    variableExpenseChangePct: 0,
  };
  const none = buildWorkspace(analysis, { ...inputs, decision: null });
  const withFryer = buildWorkspace(analysis, { ...inputs, decision });
  const range = analysis.ingest.stats.dateRange!;
  return {
    available: none.before!.available.estimateCents,
    fryer: decision,
    verdict: withFryer.evaluation!.verdict,
    low: withFryer.evaluation!.baseline.minBalance,
    maxFit: withFryer.alternatives!.maxFittingAmountCents,
    fitsFrom: withFryer.alternatives!.earliestFittingDate,
    inTransit: analysis.settlement!.pendingTotalCents,
    lagDays: analysis.settlement!.lagDays,
    matched: analysis.settlement!.matchedPayouts,
    payouts: analysis.settlement!.totalPayouts,
    history: `${yearDate(range.start)} – ${yearDate(range.end)}`,
  };
}

export default function Page() {
  const f = sampleFigures();
  return (
    <div className="min-h-screen bg-paper">
      <SiteHeader />

      <section className="bg-ink pb-0 text-white">
        <div className="mx-auto max-w-[1200px] px-5 pt-16 sm:px-8 sm:pt-24">
          <p className="text-[13px] font-medium text-white/60">Cash planning for food trucks and independent merchants</p>
          <h1 className="mt-4 max-w-[15ch] text-[44px] font-semibold leading-[1.02] tracking-[-0.04em] sm:text-[68px]">
            Know what you can afford before you spend.
          </h1>
          <p className="mt-6 max-w-[56ch] text-[17px] leading-relaxed text-white/75">
            Vista reads your transaction history, projects the next 30 days of cash in the bank, and tests a purchase against your
            upcoming bills and the reserve you want to keep. You see the answer, and the arithmetic behind it, before the money moves.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard?demo=true"
              className="inline-flex h-11 items-center gap-2 rounded-md bg-brand px-5 text-[15px] font-semibold text-ink transition-[filter] hover:brightness-95"
            >
              Explore demo
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              href="/onboard"
              className="inline-flex h-11 items-center rounded-md border border-white/20 px-5 text-[15px] font-medium text-white transition-colors hover:border-white/40 hover:bg-white/5"
            >
              Use your own data
            </Link>
          </div>
          <p className="mt-4 text-[13px] text-white/50">No sign-up. Your file is read in your browser and never uploaded.</p>

          <figure className="relative mt-14 sm:mt-16">
            <div className="overflow-hidden rounded-t-xl border border-b-0 border-white/10 bg-white/5 p-1.5 pb-0 sm:p-2 sm:pb-0">
              <Image
                src="/product/vista-workspace.jpg"
                alt={`The Vista workspace for the sample business: about ${dollars(f.available)} available to spend today, a 30-day cash chart and the decision simulator.`}
                width={2880}
                height={1640}
                priority
                sizes="(min-width: 1200px) 1184px, 100vw"
                className="h-auto w-full rounded-t-lg"
              />
            </div>
            <figcaption className="sr-only">Screenshot of the demo workspace with synthetic data.</figcaption>
          </figure>
        </div>
      </section>

      <main>
        <section aria-labelledby="simulator-heading" className="border-b border-rule bg-surface">
          <div className="mx-auto grid max-w-[1200px] gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-16 lg:py-24">
            <div>
              <h2 id="simulator-heading" className="text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-ink sm:text-[40px]">
                Try the decision before you make it.
              </h2>
              <p className="mt-4 text-[16px] leading-relaxed text-ink-2">
                Pick a purchase and a date. Vista reruns the next 30 days with normal and with weak sales and tells you whether it fits,
                is tight, or doesn&apos;t fit. When it doesn&apos;t, it checks what would.
              </p>
              <ol className="mt-8 space-y-5 border-l border-rule pl-5">
                <Step n={1} title="Start from settled cash">
                  {dollars(410_000)} in the bank, a {dollars(100_000)} reserve to protect. {dollars(f.inTransit)} of card sales is still on
                  its way, so it only counts once it lands.
                </Step>
                <Step n={2} title={`Test it: ${f.fryer.label.toLowerCase()}, ${dollars(f.fryer.amountCents)}`}>
                  <span className="font-semibold text-brick">{f.verdict === "does_not_fit" ? "Doesn't fit." : f.verdict === "tight" ? "Tight." : "Fits."}</span>{" "}
                  Even with normal sales the balance drops to {dollars(f.low.cents)} on {shortDate(f.low.date)}, under the reserve.
                </Step>
                <Step n={3} title="See what would fit">
                  Up to {dollars(f.maxFit)} fits today, or the full amount from {f.fitsFrom ? dayDate(f.fitsFrom) : "later in the month"}, after
                  the in-transit deposit lands. One click applies either.
                </Step>
              </ol>
              <p className="mt-6 text-[12px] text-ink-3">
                Figures from the synthetic demo business ({f.history}), computed by Vista&apos;s engine when this page was built.
              </p>
            </div>
            <figure className="overflow-hidden rounded-xl border border-rule bg-paper p-1.5 shadow-[0_24px_48px_-24px_rgba(13,19,33,0.25)]">
              <Image
                src="/product/vista-stress.jpg"
                alt={`Vista testing a ${dollars(f.fryer.amountCents)} fryer paid today: the verdict is "Doesn't fit", with the options Vista checked.`}
                width={2176}
                height={1304}
                sizes="(min-width: 1024px) 680px, 100vw"
                className="h-auto w-full rounded-lg"
              />
            </figure>
          </div>
        </section>

        <section aria-labelledby="trust-heading" className="bg-paper">
          <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-24">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <h2 id="trust-heading" className="max-w-[20ch] text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-ink sm:text-[40px]">
                Every number shows its work.
              </h2>
              <Link href="/methodology" className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">
                Read the methodology
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
            <div className="mt-12 grid gap-10 border-t border-rule pt-10 md:grid-cols-3 md:gap-12">
              <Principle title="Calculated, not generated">
                Fixed, tested rules in whole cents. Figures trace back to row numbers in your file, and the arithmetic behind each one is
                shown line by line.
              </Principle>
              <Principle title="Bank cash, not sales">
                A payout moves money you already earned, so it isn&apos;t counted twice. On the sample, {f.matched} of {f.payouts} payouts match
                sales minus fees, and most sales reach the bank within {f.lagDays} days.
              </Principle>
              <Principle title="AI explains, never decides">
                An optional language model may describe a result the engine already reached, using the engine&apos;s figures only. A
                validator rejects anything that changes the verdict or invents a number, and a rule-based explanation stands in.
              </Principle>
            </div>
            <p className="mt-14 max-w-[70ch] border-t border-rule pt-8 text-[14px] leading-relaxed text-ink-2">
              Vista started with interviews with five food truck owners in Bastrop and Austin, TX. Every one knew their bank balance; none
              could say with confidence whether a big purchase was safe this month. That&apos;s the one question Vista answers.
            </p>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="relative">
      <span aria-hidden className="num absolute -left-[31px] top-0 grid h-5 w-5 place-items-center rounded-full bg-ink text-[11px] font-semibold text-white">
        {n}
      </span>
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{children}</p>
    </li>
  );
}

function Principle({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{children}</p>
    </div>
  );
}
