/**
 * Reproducible evaluation of the financial engine on the bundled sample ledger.
 *   npm run eval:sample
 * Writes evals/results/sample-ledger-report.{json,md}. Output is deterministic
 * (no timestamps) so changes show up as clean diffs.
 *
 * The sample ledger is SYNTHETIC. Backtest numbers describe the engine's
 * behaviour on that data only; they are not a claim about real merchants.
 */
import fs from "node:fs";
import path from "node:path";
import {
  analyzeLedger,
  buildBaseline,
  detectRecurringObligations,
  estimateAvailableToSpend,
  evaluatePurchase,
  formatCents,
  ingestTransactions,
  projectCashFlow,
  addDays,
  eachDay,
} from "../lib/finance";

const root = path.resolve(__dirname, "..");
const csvPath = path.join(root, "public", "maria_transactions.csv");
const outDir = path.join(root, "evals", "results");
const text = fs.readFileSync(csvPath, "utf8");

/* ── Legacy (pre-Phase-1) logic, reproduced verbatim in behaviour ── */
function legacyParse(t: string) {
  return t
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.trim().split("\t"))
    .filter((p) => p.length >= 5 && !Number.isNaN(Number.parseFloat(p[1])))
    .map((p) => ({ date: p[0], amount: Number.parseFloat(p[1]) }));
}
const legacyRows = legacyParse(text);
const legacyEnd = legacyRows.reduce((m, r) => (r.date > m ? r.date : m), legacyRows[0].date);
const legacyNetAll = legacyRows.reduce((s, r) => s + r.amount, 0);
const legacyNet7 = legacyRows
  .filter((r) => r.date >= addDays(legacyEnd, -6) && r.date <= legacyEnd)
  .reduce((s, r) => s + r.amount, 0);
const commaText = text.replace(/\t/g, ",");
const legacyCommaRows = legacyParse(commaText).length;

/* ── Corrected engine ── */
const a = analyzeLedger(text);
if (!a.ingest.ok || !a.summary || !a.baseline) throw new Error("sample ledger failed validation");
const s = a.summary;
const txns = a.ingest.transactions;
const end = a.ingest.stats.dateRange!.end;
const last7 = txns.filter((t) => t.date >= addDays(end, -6) && t.date <= end && t.classification !== "transfer");
const net7 = last7.reduce((x, t) => x + t.amountCents, 0);
const commaParsed = ingestTransactions(commaText).transactions.length;

/* ── Illustrative decision scenario (assumptions are labelled) ── */
const ASSUMED_STARTING_BALANCE = 410_000; // $4,100 — the figure from Vista's merchant-research story
const ASSUMED_RESERVE = 100_000; // $1,000 cushion
const ILLUSTRATIVE_PURCHASE = { id: "p1", label: "Replacement generator", amountCents: 120_000, date: addDays(end, 3) };
const baseInput = {
  baseline: a.baseline,
  startingBalanceCents: ASSUMED_STARTING_BALANCE, // settled bank cash
  obligations: a.detectedObligations,
  reserveCents: ASSUMED_RESERVE,
  settlementLagDays: a.settlement!.lagDays,
  pendingDeposits: a.settlement!.pending,
};
const fBase = projectCashFlow({ ...baseInput, revenueCase: "baseline" });
const fDown = projectCashFlow({ ...baseInput, revenueCase: "downside" });
const available = estimateAvailableToSpend(baseInput);
const purchase = evaluatePurchase(baseInput, ILLUSTRATIVE_PURCHASE);

/* ── Backtest: fit on history up to a cutoff, project the next 28 days, compare ── */
const HOLDOUT_DAYS = 28;
const cutoff = addDays(end, -HOLDOUT_DAYS);
const train = txns.filter((t) => t.date <= cutoff);
const trainObligations = detectRecurringObligations(train, cutoff);
const trainBaseline = buildBaseline(train, { asOf: cutoff, recurring: trainObligations });
const bt = (rc: "baseline" | "downside") =>
  projectCashFlow({ baseline: trainBaseline, startingBalanceCents: 0, obligations: trainObligations, horizonDays: HOLDOUT_DAYS, revenueCase: rc });
const btBase = bt("baseline");
const btDown = bt("downside");
const holdoutDates = eachDay(addDays(cutoff, 1), end);
const actualDay = (d: string, f: (c: string) => boolean) =>
  txns.filter((t) => t.date === d && f(t.classification)).reduce((x, t) => x + t.amountCents, 0);
const weeks = [0, 1, 2, 3].map((w) => {
  const ds = holdoutDates.slice(w * 7, w * 7 + 7);
  const sum = (arr: { date: string }[], f: (x: any) => number) =>
    arr.filter((x) => ds.includes(x.date)).reduce((acc, x) => acc + f(x), 0);
  const actualSales = ds.reduce((x, d) => x + actualDay(d, (c) => c === "revenue"), 0);
  const actualNet = ds.reduce((x, d) => x + actualDay(d, (c) => c !== "transfer"), 0);
  return {
    week: w + 1,
    start: ds[0],
    end: ds[ds.length - 1],
    actualGrossSalesCents: actualSales,
    projectedGrossSalesCents: sum(btBase.days, (x) => x.grossSalesCents),
    downsideGrossSalesCents: sum(btDown.days, (x) => x.grossSalesCents),
    actualNetCents: actualNet,
    projectedNetCents: sum(btBase.days, (x) => x.netCents),
  };
});
const ape = weeks.map((w) => Math.abs(w.projectedGrossSalesCents - w.actualGrossSalesCents) / w.actualGrossSalesCents);
const actualHoldoutNet = weeks.reduce((x, w) => x + w.actualNetCents, 0);
const backtest = {
  cutoff,
  trainingWindow: trainBaseline.window,
  holdout: { start: holdoutDates[0], end, days: HOLDOUT_DAYS },
  weeks,
  weeklySalesMAPE: Number(((ape.reduce((x, v) => x + v, 0) / ape.length) * 100).toFixed(2)),
  weeksActualSalesAtOrAboveDownside: weeks.filter((w) => w.actualGrossSalesCents >= w.downsideGrossSalesCents).length,
  holdoutNet: { projectedCents: btBase.totals.netCents, actualCents: actualHoldoutNet, errorCents: btBase.totals.netCents - actualHoldoutNet },
  caveat: "Synthetic sample data, single 28-day holdout. Not evidence of real-world accuracy.",
};

const report = {
  dataset: { file: "public/maria_transactions.csv", synthetic: true, ...a.ingest.stats, issues: a.ingest.issues },
  beforeAfter: {
    ninetyDayNet: { legacyDollars: Number(legacyNetAll.toFixed(2)), correctedCents: s.netOperatingCashFlow.cents },
    last7DaysNet: { legacyDollars: Number(legacyNet7.toFixed(2)), correctedCents: net7 },
    commaSeparatedCopyRowsParsed: { legacy: legacyCommaRows, corrected: commaParsed },
  },
  summary: {
    period: s.period,
    grossSalesCents: s.grossSales.cents,
    refundsCents: s.refunds.cents,
    processingFeesCents: s.processingFees.cents,
    operatingExpensesCents: s.operatingExpenses.cents,
    netOperatingCashFlowCents: s.netOperatingCashFlow.cents,
    transfersExcludedCents: s.transfersExcluded.cents,
    operatingExpensesByCategory: Object.fromEntries(Object.entries(s.operatingExpensesByCategory).map(([k, v]) => [k, v.cents])),
  },
  reconciliation: a.reconciliation,
  settlement: {
    method: a.settlement!.method,
    lagDays: a.settlement!.lagDays,
    lagDistribution: a.settlement!.lagDistribution,
    matchedPayouts: a.settlement!.matchedPayouts,
    totalPayouts: a.settlement!.totalPayouts,
    pendingTotalCents: a.settlement!.pendingTotalCents,
    overdueTotalCents: a.settlement!.overdueTotalCents,
  },
  detectedObligations: a.detectedObligations.map((o) => ({ label: o.label, amountCents: o.amountCents, schedule: o.schedule, evidenceIds: o.evidenceIds })),
  baseline: {
    window: a.baseline.window,
    weekdays: a.baseline.weekdays.map(({ evidenceIds, ...w }) => w),
    refundRate: Number(a.baseline.refundRate.toFixed(5)),
    feeRate: Number(a.baseline.feeRate.toFixed(5)),
    variableExpensePerDayCents: Number(a.baseline.variableExpensePerDayCents.toFixed(2)),
    assumptions: a.baseline.assumptions,
  },
  illustrativeScenario: {
    assumptions: { startingBalanceCents: ASSUMED_STARTING_BALANCE, reserveCents: ASSUMED_RESERVE, note: "User-entered values in the product; fixed here for reproducibility." },
    baseline: { endingBalanceCents: fBase.endingBalanceCents, minBalance: fBase.minBalance, totals: fBase.totals },
    downside: { endingBalanceCents: fDown.endingBalanceCents, minBalance: fDown.minBalance, totals: fDown.totals },
    availableToSpend: { estimateCents: available.estimateCents, baselineCents: available.baseline.availableCents },
    purchase: { ...ILLUSTRATIVE_PURCHASE, verdict: purchase.verdict, baselineHeadroomCents: purchase.baselineHeadroomCents, downsideHeadroomCents: purchase.downsideHeadroomCents },
  },
  backtest,
};

const $ = (c: number) => formatCents(c);
const md = `# Sample ledger evaluation

Generated by \`npm run eval:sample\` from \`public/maria_transactions.csv\` (**synthetic data**).

## Ingestion
${a.ingest.stats.dataRows} rows, delimiter \`${JSON.stringify(a.ingest.stats.delimiter)}\`, ${a.ingest.stats.validRows} valid, ${a.ingest.stats.invalidRows} invalid, ${a.ingest.stats.duplicateRows} duplicates, ${a.ingest.stats.transferRows} transfers (payouts). Issues: ${a.ingest.issues.length ? a.ingest.issues.map((i) => i.message).join("; ") : "none"}.

## Before / after
| Figure | Legacy | Corrected |
|---|---|---|
| Net cash flow, full file (${s.period.start} to ${s.period.end}) | $${legacyNetAll.toFixed(2)} | ${$(s.netOperatingCashFlow.cents)} |
| Net cash flow, last 7 days | $${legacyNet7.toFixed(2)} | ${$(net7)} |
| Rows parsed from a comma-separated copy | ${legacyCommaRows} | ${commaParsed} |

Legacy logic summed every row, so each sale was counted again as its payout, and each fee was deducted from the sale and again inside the (already net) payout.

## Summary (merchant cash basis)
| | |
|---|---|
| Gross sales | ${$(s.grossSales.cents)} |
| Refunds | ${$(s.refunds.cents)} |
| Processing fees | ${$(s.processingFees.cents)} |
| Operating expenses | ${$(s.operatingExpenses.cents)} |
| **Net operating cash flow** | **${$(s.netOperatingCashFlow.cents)}** |
| Payouts excluded as transfers | ${$(s.transfersExcluded.cents)} |

Payout reconciliation: sales net of fees ${$(a.reconciliation!.salesNetOfFeesCents)} − payouts ${$(a.reconciliation!.payoutsCents)} = ${$(a.reconciliation!.unsettledCents)} unsettled. ${a.reconciliation!.explanation}

## Settlement timing
${a.settlement!.explanation} Lag distribution: ${JSON.stringify(a.settlement!.lagDistribution)}. In transit at file end: ${$(a.settlement!.pendingTotalCents)} (not spendable until it lands).

## Detected monthly obligations
${a.detectedObligations.map((o) => `- ${o.label}: ${$(o.amountCents)} on day ${o.schedule.kind === "monthly" ? o.schedule.dayOfMonth : "-"} (${o.evidenceIds.length} occurrences)`).join("\n")}

## Illustrative 30-day scenario
Assumptions: settled bank balance ${$(ASSUMED_STARTING_BALANCE)}, reserve ${$(ASSUMED_RESERVE)}, card sales deposited ${a.settlement!.lagDays} days after the sale (measured from payouts).
| | Baseline | Downside (weekday 25th percentile sales) |
|---|---|---|
| Ending balance (${fBase.endDate}) | ${$(fBase.endingBalanceCents)} | ${$(fDown.endingBalanceCents)} |
| Lowest balance | ${$(fBase.minBalance.cents)} on ${fBase.minBalance.date} | ${$(fDown.minBalance.cents)} on ${fDown.minBalance.date} |
| Available to spend today | ${$(available.baseline.availableCents)} | ${$(available.downside.availableCents)} |

Purchase check: ${ILLUSTRATIVE_PURCHASE.label}, ${$(ILLUSTRATIVE_PURCHASE.amountCents)} on ${ILLUSTRATIVE_PURCHASE.date} → **${purchase.verdict}**. ${purchase.explanation}

## Backtest (synthetic data, one holdout)
Trained on ${trainBaseline.window.start} to ${cutoff}; projected ${holdoutDates[0]} to ${end}. Compared on the recognised-sales basis (settlement delay 0), because actual weekly net is measured from sales, not deposits.
| Week | Actual sales | Projected sales | Downside sales | Actual net | Projected net |
|---|---|---|---|---|---|
${weeks.map((w) => `| ${w.week} (${w.start}) | ${$(w.actualGrossSalesCents)} | ${$(w.projectedGrossSalesCents)} | ${$(w.downsideGrossSalesCents)} | ${$(w.actualNetCents)} | ${$(w.projectedNetCents)} |`).join("\n")}

Weekly sales MAPE: ${backtest.weeklySalesMAPE}%. Weeks with actual sales at or above the downside case: ${backtest.weeksActualSalesAtOrAboveDownside}/4. 28-day net: projected ${$(btBase.totals.netCents)}, actual ${$(actualHoldoutNet)}.

${backtest.caveat}
`;

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "sample-ledger-report.json"), JSON.stringify(report, null, 2) + "\n");
fs.writeFileSync(path.join(outDir, "sample-ledger-report.md"), md);
console.log(md);
