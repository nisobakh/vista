"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Download, FileText, Lock, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { ingestTransactions, MAX_FILE_BYTES } from "@/lib/finance/ingest";
import { UPLOAD_KEY, UPLOAD_NAME_KEY } from "@/lib/workspace/storage";
import { SiteFooter, SiteHeader } from "@/components/site/site-header";

/**
 * Upload: one step. The earlier questionnaire (business type, worries, upcoming
 * expenses) was removed because none of its answers changed the analysis.
 * Older links to /onboard?step=upload land here too.
 */
const EXAMPLE_ROWS = [
  ["2026-01-05", "412.50", "sale", "food_sales", "Daily food truck sales"],
  ["2026-01-05", "-11.96", "fee", "processing_fees", "Card processing fee"],
  ["2026-01-06", "-318.20", "expense", "produce", "Produce restock"],
  ["2026-01-07", "400.54", "payout", "bank_deposit", "Card processor deposit"],
];

export default function OnboardPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const choose = useCallback((f: File) => {
    setError(null);
    if (!/\.(csv|tsv|txt)$/i.test(f.name)) {
      setFile(null);
      setError("Please choose a .csv file (comma- or tab-separated).");
      return;
    }
    if (f.size > MAX_FILE_BYTES) {
      setFile(null);
      setError("That file is larger than 2 MB. Export a shorter date range (90 days is enough).");
      return;
    }
    setFile(f);
  }, []);

  function analyze() {
    if (!file) return;
    setBusy(true);
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = (e.target?.result as string) ?? "";
      // Validate here so a bad file is caught before the workspace, and sample data never stands in for it.
      const result = ingestTransactions(text);
      if (!result.ok) {
        const errors = result.issues.filter((i) => i.severity === "error");
        setError(errors.slice(0, 3).map((i) => i.message).join(" ") || "We couldn't read any transactions from this file.");
        setBusy(false);
        return;
      }
      sessionStorage.setItem(UPLOAD_KEY, text);
      sessionStorage.setItem(UPLOAD_NAME_KEY, file.name);
      router.push("/dashboard");
    };
    reader.onerror = () => {
      setError("We couldn't read that file. Please try again.");
      setBusy(false);
    };
    reader.readAsText(file);
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <SiteHeader active="upload" />
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[36px]">Analyze your own transactions</h1>
        <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-2">
          Upload a CSV of the last 60 to 90 days. Vista checks every row, then asks for your bank balance before it projects anything.
        </p>

        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-6">
          {/* Upload */}
          <section aria-labelledby="upload-heading" className="self-start rounded-lg border border-rule bg-surface p-5 shadow-panel sm:p-6">
            <h2 id="upload-heading" className="text-[15px] font-semibold text-ink">
              Your file
            </h2>
            <div
              role="button"
              tabIndex={0}
              aria-describedby="upload-hint"
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), inputRef.current?.click())}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files[0];
                if (f) choose(f);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              className={cn(
                "mt-4 flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-6 py-10 text-center transition-colors",
                dragging ? "border-ink bg-sunk" : error ? "border-brick/50 bg-brick-bg" : file ? "border-forest/50 bg-forest-bg" : "border-input bg-paper hover:border-ink-3"
              )}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) choose(f);
                }}
              />
              {file ? (
                <>
                  <FileText className={cn("h-6 w-6", error ? "text-brick" : "text-forest")} aria-hidden />
                  <p className="mt-2 text-[14px] font-semibold text-ink">{file.name}</p>
                  <p className="mt-0.5 text-[12px] text-ink-3">{(file.size / 1024).toFixed(0)} KB · click to replace</p>
                </>
              ) : (
                <>
                  <Upload className="h-6 w-6 text-ink-3" aria-hidden />
                  <p className="mt-2 text-[14px] font-semibold text-ink">Drop your CSV here, or click to choose</p>
                  <p id="upload-hint" className="mt-0.5 text-[12px] text-ink-3">
                    .csv or tab-separated · up to 2 MB
                  </p>
                </>
              )}
            </div>

            {error && (
              <p role="alert" className="mt-3 flex gap-2 rounded-md bg-brick-bg px-3 py-2 text-[13px] leading-relaxed text-brick">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>{error}</span>
              </p>
            )}

            <button
              type="button"
              disabled={!file || busy}
              onClick={analyze}
              className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-ink text-[15px] font-semibold text-white transition-colors hover:bg-ink/85 disabled:cursor-not-allowed disabled:bg-ink/30"
            >
              {busy ? "Checking your file…" : "Analyze my cash flow"}
              {!busy && <ArrowRight className="h-4 w-4" aria-hidden />}
            </button>

            <p className="mt-4 flex gap-2 text-[12px] leading-relaxed text-ink-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden />
              Your file is read and calculated in this browser tab. It isn&apos;t uploaded to a server, stored after you close the tab, or
              sent to an AI service.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4 text-[13px]">
              <span className="text-ink-2">Not ready? Try the synthetic sample business.</span>
              <Link href="/dashboard?demo=true" className="font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
                Explore demo
              </Link>
            </div>
          </section>

          {/* What Vista needs */}
          <section aria-labelledby="needs-heading" className="rounded-lg border border-rule bg-surface p-5 shadow-panel sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="needs-heading" className="text-[15px] font-semibold text-ink">
                What the file needs
              </h2>
              <a
                href="/vista-example.csv"
                download
                className="inline-flex items-center gap-1.5 rounded-md border border-input px-2.5 py-1 text-[12px] font-semibold text-ink transition-colors hover:bg-sunk"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                Download example CSV
              </a>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
              A header row with <Code>date</Code>, <Code>amount</Code>, <Code>type</Code>, and optionally <Code>category</Code> and{" "}
              <Code>description</Code>. Money in is positive, money out negative. Types: sale, refund, expense, fee, payout, transfer.
            </p>
            <div className="mt-3 overflow-x-auto rounded-md border border-rule">
              <table className="num w-full min-w-[460px] text-[12px]">
                <thead className="bg-sunk text-left text-ink-2">
                  <tr>
                    {["date", "amount", "type", "category", "description"].map((h) => (
                      <th key={h} scope="col" className="px-2.5 py-1.5 font-mono font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {EXAMPLE_ROWS.map((r) => (
                    <tr key={r.join()} className="border-t border-rule text-ink">
                      {r.map((c, i) => (
                        <td key={i} className={cn("px-2.5 py-1.5", i === 1 && "text-right", i > 2 && "text-ink-2")}>
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <dl className="mt-5 space-y-4 text-[13px] leading-relaxed">
              <Need title="Your bank balance comes next">
                The file shows sales and spending, not what&apos;s in the bank. After the upload you enter your settled balance for the last
                day in the file. Nothing is projected until you do.
              </Need>
              <Need title="Upcoming bills">
                Vista finds bills that repeat monthly in the file. Add anything paid from another account, such as payroll, rent or loan
                payments, in the Bills tab.
              </Need>
              <Need title="Payouts aren't income">
                Mark card-processor deposits as <Code>payout</Code>. Vista uses them to learn how long sales take to reach the bank and never
                counts them as sales.
              </Need>
              <Need title="What isn't supported yet">
                Raw Square, Toast or bank exports use different columns and aren&apos;t read directly. Rearrange them into the format above. With
                under 4 weeks of history Vista warns that weekly patterns are unreliable; 8 weeks or more is better. Seasonal swings, holidays and weather aren&apos;t modelled.
              </Need>
            </dl>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded-[3px] bg-sunk px-1 py-px font-mono text-[12px] text-ink">{children}</code>;
}

function Need({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-l-2 border-rule pl-3">
      <dt className="font-semibold text-ink">{title}</dt>
      <dd className="mt-0.5 text-ink-2">{children}</dd>
    </div>
  );
}
