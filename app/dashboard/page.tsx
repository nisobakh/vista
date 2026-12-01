"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { analyzeLedger } from "@/lib/finance";
import { Workspace, type Dataset } from "@/components/workspace/workspace";
import { UPLOAD_KEY, UPLOAD_NAME_KEY } from "@/lib/workspace/storage";
import { SiteHeader } from "@/components/site/site-header";

type Load = { status: "loading" } | { status: "none" } | { status: "error"; message: string } | { status: "ready"; dataset: Dataset };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-paper">
      <SiteHeader />
      <main className="mx-auto max-w-[640px] px-5 py-16 sm:px-8">{children}</main>
    </div>
  );
}

function DashboardContent() {
  const params = useSearchParams();
  const wantsSample = params.get("demo") === "true";
  const [load, setLoad] = useState<Load>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    if (wantsSample) {
      fetch("/maria_transactions.csv")
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.text();
        })
        .then((text) => !cancelled && setLoad({ status: "ready", dataset: { text, source: "sample", name: "Maria's Tacos" } }))
        .catch(() => !cancelled && setLoad({ status: "error", message: "The sample file couldn't be loaded. Refresh to try again." }));
    } else {
      // The uploaded file stays in this tab's sessionStorage only; it is never sent to a server.
      const text = sessionStorage.getItem(UPLOAD_KEY);
      const name = sessionStorage.getItem(UPLOAD_NAME_KEY) ?? "Your file";
      setLoad(text ? { status: "ready", dataset: { text, source: "upload", name } } : { status: "none" });
    }
    return () => {
      cancelled = true;
    };
  }, [wantsSample]);

  const analysis = useMemo(() => (load.status === "ready" ? analyzeLedger(load.dataset.text) : null), [load]);

  if (load.status === "loading") {
    return (
      <Shell>
        <p className="text-[15px] text-ink-2" role="status">
          Reading transactions…
        </p>
      </Shell>
    );
  }
  if (load.status === "error") {
    return (
      <Shell>
        <p className="text-[15px] text-brick" role="alert">
          {load.message}
        </p>
      </Shell>
    );
  }
  if (load.status === "none") {
    return (
      <Shell>
        <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.03em] text-ink">No file loaded</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
          Upload a transaction file to see your own numbers, or explore the sample food truck first.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/onboard?step=upload" className="rounded-md bg-ink px-4 py-2.5 text-[15px] font-medium text-white hover:bg-ink/90">
            Upload a file
          </Link>
          <Link href="/dashboard?demo=true" className="rounded-md border border-[hsl(var(--input))] px-4 py-2.5 text-[15px] font-medium text-ink hover:bg-sunk">
            Explore the sample
          </Link>
        </div>
      </Shell>
    );
  }

  if (!analysis || !analysis.ingest.ok) {
    const errors = analysis?.ingest.issues.filter((i) => i.severity === "error") ?? [];
    return (
      <Shell>
        <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.03em] text-ink">We couldn&apos;t use this file</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
          Nothing was calculated, and no sample data was swapped in. Here&apos;s what needs fixing:
        </p>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-[14px] text-ink">
          {errors.slice(0, 8).map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
        <Link href="/onboard?step=upload" className="mt-6 inline-block rounded-md bg-ink px-4 py-2.5 text-[15px] font-medium text-white hover:bg-ink/90">
          Upload a corrected file
        </Link>
      </Shell>
    );
  }

  return <Workspace key={load.dataset.source + load.dataset.name} dataset={load.dataset} initialAnalysis={analysis} />;
}

export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <DashboardContent />
    </Suspense>
  );
}
