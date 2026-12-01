"use client";

import { useEffect, useMemo, useState } from "react";
import { hashContext } from "@/lib/brief/context";
import { ruleBasedBrief } from "@/lib/brief/fallback";
import { validateBrief } from "@/lib/brief/validate";
import type { AlternativeId, BriefContext, DecisionBrief } from "@/lib/brief/types";
import { dollars, shortDate } from "@/lib/workspace/format";
import type { EvidenceTab } from "./evidence-sheet";
import { cn } from "@/lib/utils";
import sampleExample from "@/evals/results/sample-ai-brief.json";

/** Replace {{metric}} placeholders with the engine's values. The model never supplies a number. */
export function fillMetrics(text: string, ctx: BriefContext): string {
  return text.replace(/\{\{([a-z0-9_]{1,40})\}\}/g, (_, id: string) => {
    const m = ctx.metrics[id];
    if (!m) return "—";
    if (m.unit === "usd") return dollars(Math.round(Number(m.value) * 100));
    if (m.unit === "date") return shortDate(String(m.value));
    if (m.unit === "days") return `${m.value} day${m.value === 1 ? "" : "s"}`;
    if (m.unit === "percent") return `${Number(m.value) > 0 ? "+" : ""}${m.value}%`;
    return String(m.value);
  });
}

const EVIDENCE_TAB: Record<BriefContext["evidence"][number]["type"], EvidenceTab> = {
  bill: "bills",
  pending_deposit: "deposits",
  sales_pattern: "sales",
  lowest_point: "decision",
  decision: "decision",
  data_check: "limits",
};

const EVIDENCE_LABEL: Record<BriefContext["evidence"][number]["type"], string> = {
  bill: "bill",
  pending_deposit: "deposits",
  sales_pattern: "sales pattern",
  lowest_point: "daily numbers",
  decision: "your inputs",
  data_check: "data check",
};

const FALLBACK_NOTE: Record<NonNullable<DecisionBrief["fallbackReason"]>, string> = {
  disabled: "AI explanations are switched off here.",
  unavailable: "The AI service didn't respond.",
  timeout: "The AI service took too long.",
  rejected: "The AI's draft failed Vista's checks, so it wasn't shown.",
  rate_limited: "Too many AI requests right now.",
  not_requested: "",
};

type AiState =
  | { status: "idle" }
  | { status: "loading"; hash: string }
  | { status: "done"; result: DecisionBrief & { validationErrorCount?: number } };

export function DecisionBriefView({
  ctx,
  onOpenEvidence,
  onAlternative,
}: {
  ctx: BriefContext;
  onOpenEvidence: (tab: EvidenceTab) => void;
  onAlternative: (id: AlternativeId) => void;
}) {
  const hash = useMemo(() => hashContext(ctx), [ctx]);
  const rules = useMemo(() => ruleBasedBrief(ctx), [ctx]);
  const [live, setLive] = useState(false);
  const [ai, setAi] = useState<AiState>({ status: "idle" });
  const [preferRules, setPreferRules] = useState(false);
  // A pre-generated AI brief exists only for the sample's default scenario. It is shown only
  // when the scenario matches exactly and it still passes the validator.
  const example = useMemo(
    () => (sampleExample.contextHash === hash && validateBrief(sampleExample.brief, ctx).ok ? sampleExample : null),
    [hash, ctx]
  );

  useEffect(() => {
    let cancelled = false;
    fetch("/api/brief")
      .then((r) => (r.ok ? r.json() : { live: false }))
      .then((d) => !cancelled && setLive(Boolean(d.live)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function ask() {
    setAi({ status: "loading", hash });
    try {
      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: ctx }),
      });
      const data = (await res.json()) as DecisionBrief & { validationErrorCount?: number };
      // Re-check on the client: never render an AI brief that fails validation.
      if (data.source === "ai" && !validateBrief(data.brief, ctx).ok) {
        setAi({ status: "done", result: { ...data, source: "rules", brief: rules, fallbackReason: "rejected" } });
      } else {
        setAi({ status: "done", result: data });
      }
    } catch {
      setAi({ status: "done", result: { source: "rules", contextHash: hash, brief: rules, fallbackReason: "unavailable" } });
    }
  }

  const aiCurrent = ai.status === "done" && ai.result.contextHash === hash ? ai.result : null;
  const aiStale = ai.status === "done" && ai.result.contextHash !== hash && ai.result.source === "ai";
  const shown = aiCurrent?.source === "ai" ? aiCurrent : null;
  const showExample = !shown && !!example && !preferRules;
  const brief = shown ? shown.brief : showExample ? (example!.brief as DecisionBrief["brief"]) : rules;
  const loading = ai.status === "loading" && ai.hash === hash;
  const evidenceById = new Map(ctx.evidence.map((e) => [e.id, e]));

  const source = shown
    ? { tag: "Live AI", cls: "bg-ink text-white", note: `AI-written explanation (${shown.model ?? "model"}), checked against Vista's numbers. Figures come from Vista, not the AI.` }
    : showExample
      ? {
          tag: "Pre-generated AI example",
          cls: "bg-brand text-ink",
          note: `Pre-generated AI example (${example!.model}, ${shortDate(example!.generatedAt.slice(0, 10))}), not written live. It passed Vista's checks; figures come from Vista, not the AI.`,
        }
      : { tag: "Rule-based", cls: "bg-sunk text-ink-2", note: "Written by Vista's rules from the numbers above. Not AI." };
  const actionable = brief.next_step.alternative_id && brief.next_step.alternative_id !== "proceed_as_planned";

  return (
    <section aria-labelledby="brief-heading">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id="brief-heading" className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          In plain words
        </h3>
        <span className={cn("rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold", source.cls)}>{source.tag}</span>
        <p className="basis-full text-[12px] text-ink-3">{source.note}</p>
      </div>

      <p className="mt-3 max-w-[70ch] text-[15px] font-medium leading-relaxed text-ink">{fillMetrics(brief.summary, ctx)}</p>

      <ul className="mt-2.5 max-w-[70ch] space-y-1.5 text-[13px] leading-relaxed text-ink-2">
        {brief.considerations.map((c, i) => (
          <li key={i} className="flex gap-2">
            <span aria-hidden className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-ink-3" />
            <span>
              {fillMetrics(c.text, ctx)}{" "}
              {c.evidence_ids.map((id) => {
                const e = evidenceById.get(id);
                if (!e) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onOpenEvidence(EVIDENCE_TAB[e.type])}
                    className="mr-1 text-[12px] font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                  >
                    see {EVIDENCE_LABEL[e.type]}
                  </button>
                );
              })}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3.5 flex max-w-[70ch] flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-rule bg-paper px-3 py-2.5">
        <p className="min-w-0 flex-1 text-[13px] text-ink">
          <span className="font-semibold">Next step: </span>
          {fillMetrics(brief.next_step.text, ctx)}
        </p>
        {actionable && (
          <button
            type="button"
            onClick={() => onAlternative(brief.next_step.alternative_id as AlternativeId)}
            className="shrink-0 rounded-[5px] bg-ink px-2.5 py-1.5 text-[12px] font-semibold text-white hover:bg-ink/85"
          >
            Apply it
          </button>
        )}
      </div>

      {brief.uncertainties.length > 0 && (
        <p className="mt-2.5 max-w-[70ch] text-[12px] leading-relaxed text-ink-3">
          <span className="font-medium text-ink-2">Can&apos;t account for: </span>
          {brief.uncertainties.map((u) => fillMetrics(u.text, ctx).replace(/\.$/, "")).join(" · ")}.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3 text-[12px]">
        {live && (
          <button
            type="button"
            onClick={ask}
            disabled={loading}
            className={cn(
              "rounded-md border border-[hsl(var(--input))] bg-[hsl(var(--surface))] px-3 py-1.5 font-medium text-ink hover:bg-sunk",
              loading && "opacity-60"
            )}
          >
            {loading ? "Asking…" : shown ? "Ask again" : "Ask AI to explain this"}
          </button>
        )}
        {example && !shown && (
          <button
            type="button"
            onClick={() => setPreferRules((v) => !v)}
            className="font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
          >
            {preferRules ? "Show the AI example" : "Show Vista's rule-based version"}
          </button>
        )}
        {live && !shown && !loading && (
          <span className="text-ink-3">Sends only the figures shown here, never your transactions.</span>
        )}
        {aiCurrent && aiCurrent.source === "rules" && aiCurrent.fallbackReason && (
          <span role="status" className="text-caution">
            {FALLBACK_NOTE[aiCurrent.fallbackReason]} Showing the rule-based explanation.
          </span>
        )}
        {aiStale && !loading && (
          <span role="status" className="text-ink-3">
            Your earlier AI explanation was for different numbers, so it&apos;s hidden.
          </span>
        )}
      </div>
    </section>
  );
}
