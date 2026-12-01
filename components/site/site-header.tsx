import Link from "next/link";
import { cn } from "@/lib/utils";

/** The marketing and utility header shared by the landing, upload and methodology pages. */
export function SiteHeader({ active, className }: { active?: "methodology" | "upload"; className?: string }) {
  return (
    <header className={cn("bg-ink text-white", className)}>
      <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-5 px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2 text-[16px] font-semibold tracking-[-0.02em]">
          <span aria-hidden className="grid h-6 w-6 place-items-center rounded-[5px] bg-brand text-[13px] font-bold text-ink">
            V
          </span>
          Vista
        </Link>
        <nav aria-label="Site" className="ml-auto flex items-center gap-1 text-[13px] sm:gap-2">
          <Link
            href="/methodology"
            aria-current={active === "methodology" ? "page" : undefined}
            className={cn("hidden rounded-md px-2.5 py-1.5 transition-colors hover:text-white sm:inline", active === "methodology" ? "text-white" : "text-white/70")}
          >
            How it works
          </Link>
          <Link
            href="/onboard"
            aria-current={active === "upload" ? "page" : undefined}
            className={cn("rounded-md px-2.5 py-1.5 transition-colors hover:text-white", active === "upload" ? "text-white" : "text-white/70")}
          >
            Use your own data
          </Link>
          <Link
            href="/dashboard?demo=true"
            className="rounded-md bg-brand px-3 py-1.5 font-semibold text-ink transition-[filter] hover:brightness-95"
          >
            Explore demo
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-rule bg-surface">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-5 py-8 text-[12px] leading-relaxed text-ink-3 sm:flex-row sm:items-start sm:justify-between sm:px-8">
        <p className="max-w-[70ch]">
          Vista is a planning aid, not financial, tax or lending advice. Projections are estimates from your own history, not guarantees.
          The demo business, Maria&apos;s Tacos, is synthetic.
        </p>
        <nav aria-label="Footer" className="flex shrink-0 gap-4">
          <Link href="/methodology" className="hover:text-ink">
            Methodology
          </Link>
          <a href="/vista-example.csv" download className="hover:text-ink">
            Example CSV
          </a>
        </nav>
      </div>
    </footer>
  );
}
