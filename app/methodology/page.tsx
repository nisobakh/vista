import type { Metadata } from "next";
import ledger from "@/evals/results/sample-ledger-report.json";
import briefMock from "@/evals/results/brief-mock-eval.json";
import briefLive from "@/evals/results/brief-live-eval.json";
import { formatCents } from "@/lib/finance/money";
import { SiteFooter, SiteHeader } from "@/components/site/site-header";

export const metadata: Metadata = {
  title: "How Vista works — methodology",
  description: "How Vista turns a transaction file into a cash decision: accounting basis, settlement, forecast, decision rules, AI guardrails and evaluation.",
};

const $ = (c: number) => formatCents(c).replace(/^-/, "−");

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-rule pt-8">
      <h2 id={id} className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink">
        {title}
      </h2>
      <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-ink-2">{children}</div>
    </section>
  );
}

export default function MethodologyPage() {
  const ba = ledger.beforeAfter;
  const bt = ledger.backtest;
  const st = ledger.settlement;
  const lm = briefLive.metrics;
  return (
    <div className="min-h-screen bg-paper">
      <SiteHeader active="methodology" />
      <main className="mx-auto max-w-[72ch] space-y-10 px-5 pb-24 pt-12 sm:px-8">
        <div>
          <h1 className="text-[40px] font-semibold leading-[1.05] tracking-[-0.035em] text-ink sm:text-[48px]">How Vista works</h1>
          <p className="mt-4 text-[17px] leading-relaxed text-ink-2">
            Vista answers one question for a small business: can I make this spending decision without putting upcoming bills and my
            cash cushion at risk? Every number comes from fixed, tested rules. AI is only allowed to explain them.
          </p>
        </div>

        <Section id="why" title="Where it started">
          <p>
            Vista began with interviews with five food truck owners in Bastrop and Austin, TX. Every owner knew their bank balance; none
            could say confidently whether they were ahead or behind. Early versions summarised past spending and failed the same test:
            they needed interpreting. Vista now looks forward and answers in plain words.
          </p>
          <p className="text-[14px] text-ink-3">
            The sample business, Maria&apos;s Tacos, is synthetic. No results on this page come from real merchants.
          </p>
        </Section>

        <Section id="data" title="1. Reading the file">
          <p>
            Comma- or tab-separated files with <code className="font-mono text-[13px]">date, amount, type</code> (plus optional category and
            description). Amounts are parsed straight into whole cents, never floating-point dollars. Dates, amounts, types and signs are
            checked row by row. A file with more than 10% bad rows is rejected, and sample data is never swapped in for a bad upload.
            Identical rows are kept and flagged for the owner to decide.
          </p>
        </Section>

        <Section id="basis" title="2. Sales, fees and payouts">
          <p>
            A payout moves money already earned from a sale into the bank. Counting both doubled income in Vista&apos;s first version. On the
            sample file, the full-period net was <b className="font-medium text-ink">${ba.ninetyDayNet.legacyDollars.toLocaleString("en-US")}</b> before
            the fix and <b className="font-medium text-ink">{$(ba.ninetyDayNet.correctedCents)}</b> after; the last seven days went from $
            {ba.last7DaysNet.legacyDollars.toLocaleString("en-US")} to {$(ba.last7DaysNet.correctedCents)}.
          </p>
          <p>
            For projections Vista works in settled bank cash. It matches payouts to sales minus fees ({st.matchedPayouts} of {st.totalPayouts} match
            exactly on the sample) and uses a delay that covers at least three in four sale days ({st.lagDays} days). Card sales not yet
            deposited ({$(st.pendingTotalCents)} on the sample) count only on the day they&apos;re expected to land.
          </p>
        </Section>

        <Section id="forecast" title="3. The 30-day projection">
          <p>
            Sales repeat the average of each weekday over the last eight weeks, with closed days counted as zero. Fees and refunds follow
            the same share of sales. Other costs are spread evenly per day, and monthly bills are detected from the history (same
            description, monthly, similar amount) or added by the owner.
          </p>
          <p>
            “Weak sales” uses each weekday&apos;s slower days (the lower of the average and the 25th percentile). It is one plausible bad
            month, not a probability or a worst case, so Vista never draws it as a confidence band.
          </p>
        </Section>

        <Section id="decision" title="4. The decision rule">
          <p>
            Available to spend today = the lowest projected balance with weak sales, minus the reserve the owner chooses. A purchase{" "}
            <b className="font-semibold text-forest">fits</b> if the balance stays at or above the reserve every day even with weak sales; it&apos;s{" "}
            <b className="font-semibold text-caution">tight</b> if that holds only with normal sales; it{" "}
            <b className="font-semibold text-brick">doesn&apos;t fit</b> otherwise. Vista also checks the largest amount that fits on the chosen
            day and the first day the full amount fits.
          </p>
        </Section>

        <Section id="ai" title="5. Where AI is allowed">
          <p>
            Optionally, a language model writes a short explanation of a decision the engine has already judged. It receives only engine
            figures and ids: no transactions, descriptions, file names or business names. It cannot write numbers; it writes placeholders
            such as <code className="font-mono text-[13px]">{"{{lowest_weak}}"}</code>, which Vista fills from the engine.
          </p>
          <p>
            Before anything is shown, a deterministic validator rejects the explanation if it changes the verdict, cites evidence that
            doesn&apos;t exist, mentions an alternative the engine didn&apos;t check, contains its own numbers, claims certainty, or strays
            into loans, investing, tax or legal advice. When AI is off, slow, unavailable or rejected, Vista shows an explanation written
            from fixed templates, clearly labelled as not AI.
          </p>
          <p>
            Live AI is off by default. The public demo uses the rule-based explanation, so it never depends on, or pays for, model calls.
            For the sample&apos;s starting scenario it also shows one explanation generated earlier by the model, unedited and labelled as
            such.
          </p>
        </Section>

        <Section id="evidence" title="6. Evidence">
          <ul className="list-disc space-y-2 pl-5 marker:text-ink-3">
            <li>
              Automated tests: financial invariants (for example, “higher costs never raise projected cash”) are checked against thousands of
              generated inputs, and expected values come from hand calculations and an independent Python script.
            </li>
            <li>
              Forecast backtest on the synthetic sample: trained up to {bt.cutoff}, projected the next {bt.holdout.days} days. Weekly sales
              error {bt.weeklySalesMAPE}%; actual sales met or beat the weak-sales case in {bt.weeksActualSalesAtOrAboveDownside} of 4 weeks.
              One holdout on made-up data: this shows the method runs as designed, not that it is accurate for real businesses.
            </li>
            <li>
              AI guardrails, mocked: {briefMock.totals.correct} of {briefMock.totals.cases} hand-written good and bad explanations were
              accepted or rejected as intended. These are not real model outputs.
            </li>
            <li>
              Live model check ({briefLive.model}, {briefLive.runAt.slice(0, 10)}): one run on {lm.raw.requests} synthetic scenarios.{" "}
              {lm.raw.acceptedFirstPass} of {lm.raw.requests} explanations passed every check on the first try, keeping the engine&apos;s
              verdict, citing only real evidence and making no unsupported claims; {lm.guarded.fallbackShown} needed the fallback. Median
              response {(lm.latencyMs.median / 1000).toFixed(1)} s, about ${lm.estCostUsd.toFixed(4)} in total. Too small to measure
              reliability. Reading them by hand found gaps the checks can&apos;t catch: one brief didn&apos;t say cash would go below
              zero, and several picked a general caveat over a specific one.
            </li>
          </ul>
        </Section>

        <Section id="limits" title="7. What Vista can't see">
          <ul className="list-disc space-y-2 pl-5 marker:text-ink-3">
            <li>Your bank balance, unless you enter it, and any costs paid outside the file.</li>
            <li>Seasons, holidays, weather and events beyond the recent weekday pattern.</li>
            <li>Day-by-day weekend batching of deposits (one constant delay is used).</li>
            <li>Raw Square or bank exports, which aren&apos;t read directly yet.</li>
            <li>The validator&apos;s wording checks use fixed patterns and can miss a cleverly phrased claim; figures, ids and verdicts are checked exactly.</li>
          </ul>
          <p className="text-[14px] text-ink-3">Vista is a planning aid, not financial, tax or lending advice.</p>
        </Section>
      </main>
      <SiteFooter />
    </div>
  );
}
