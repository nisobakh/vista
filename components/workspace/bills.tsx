"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import type { ScheduledObligation } from "@/lib/finance";
import type { WorkspaceModel } from "@/lib/workspace/model";
import { billName, dollars, shortDate } from "@/lib/workspace/format";
import { MoneyField } from "./money-field";

export function Bills({
  model,
  detected,
  disabledIds,
  onToggleDetected,
  onAdd,
  onRemove,
}: {
  model: WorkspaceModel;
  detected: ScheduledObligation[];
  disabledIds: string[];
  onToggleDetected: (id: string) => void;
  onAdd: (o: ScheduledObligation) => void;
  onRemove: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const labelId = useId();
  const dateId = useId();
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(model.horizon.start);
  const [formError, setFormError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return setFormError("Name the bill");
    if (!amount || amount <= 0) return setFormError("Enter an amount above $0");
    if (date < model.horizon.start || date > model.horizon.end)
      return setFormError(`Pick a date between ${shortDate(model.horizon.start)} and ${shortDate(model.horizon.end)}`);
    onAdd({
      id: `manual:${Date.now()}`,
      label: label.trim(),
      amountCents: amount,
      source: "manual",
      schedule: { kind: "once", date },
      evidenceIds: [],
    });
    setLabel("");
    setAmount(null);
    setFormError(null);
    setAdding(false);
  }

  return (
    <section aria-labelledby="bills-heading">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="bills-heading" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
          Bills in the next 30 days
        </h2>
        <p className="num text-[14px] text-ink-2">{dollars(model.upcomingTotalCents)}</p>
      </div>

      {model.upcoming.length === 0 ? (
        <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
          No repeating bills found in your file. Add the ones your card processor doesn&apos;t see, like rent paid from another account,
          payroll or loan payments.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-rule border-y border-rule">
          {model.upcoming.map((u) => (
            <li key={`${u.obligation.id}-${u.date}`} className="flex items-center gap-3 py-2.5 text-[14px]">
              <span className="num w-[52px] shrink-0 text-ink-3">{shortDate(u.date)}</span>
              <span className="min-w-0 flex-1 truncate text-ink">{billName(u.obligation.label)}</span>
              {u.obligation.source === "manual" && <span className="shrink-0 text-[12px] text-ink-3">you added</span>}
              <span className="num w-[72px] shrink-0 text-right text-ink">{dollars(u.obligation.amountCents)}</span>
              {u.obligation.source === "manual" && (
                <button
                  type="button"
                  onClick={() => onRemove(u.obligation.id)}
                  aria-label={`Remove ${u.obligation.label}`}
                  className="-mr-1 rounded p-1 text-ink-3 hover:bg-sunk hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {detected.length > 0 && (
        <fieldset className="mt-4">
          <legend className="text-[13px] font-medium text-ink-2">Include the monthly bills Vista found</legend>
          <div className="mt-1.5 space-y-1">
            {detected.map((o) => (
              <label key={o.id} className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink-2">
                <input
                  type="checkbox"
                  checked={!disabledIds.includes(o.id)}
                  onChange={() => onToggleDetected(o.id)}
                  className="h-4 w-4 accent-[hsl(var(--forest))]"
                />
                <span className="flex-1">{billName(o.label)}</span>
                <span className="num text-ink-3">
                  day {o.schedule.kind === "monthly" ? o.schedule.dayOfMonth : "—"} · seen {o.evidenceIds.length}×
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {adding ? (
        <form onSubmit={submit} className="mt-4 space-y-3 rounded-md border border-rule bg-[hsl(var(--surface))] p-3" noValidate>
          <div>
            <label htmlFor={labelId} className="block text-[13px] font-medium text-ink-2">
              Bill
            </label>
            <input
              id={labelId}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Payroll"
              className="mt-1 h-10 w-full rounded-md border border-[hsl(var(--input))] bg-paper px-3 text-[15px] text-ink outline-none focus:border-forest focus:ring-1 focus:ring-forest"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <MoneyField label="Amount" value={amount} onCommit={setAmount} allowEmpty />
            <div>
              <label htmlFor={dateId} className="block text-[13px] font-medium text-ink-2">
                Due
              </label>
              <input
                id={dateId}
                type="date"
                value={date}
                min={model.horizon.start}
                max={model.horizon.end}
                onChange={(e) => setDate(e.target.value)}
                className="num mt-1 h-10 w-full rounded-md border border-[hsl(var(--input))] bg-paper px-2 text-[15px] text-ink outline-none focus:border-forest focus:ring-1 focus:ring-forest"
              />
            </div>
          </div>
          {formError && <p className="text-[12px] text-brick">{formError}</p>}
          <div className="flex gap-2">
            <button type="submit" className="h-9 rounded-md bg-ink px-3 text-[14px] font-medium text-white hover:bg-ink/90">
              Add bill
            </button>
            <button type="button" onClick={() => setAdding(false)} className="h-9 rounded-md px-3 text-[14px] text-ink-2 hover:bg-sunk">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Add a bill Vista can&apos;t see
        </button>
      )}
    </section>
  );
}
