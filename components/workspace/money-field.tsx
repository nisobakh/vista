"use client";

import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/utils";
import { parseMoneyInput } from "@/lib/workspace/format";
import type { Cents } from "@/lib/finance";

function toText(cents: Cents | null) {
  if (cents === null) return "";
  const dollars = Math.floor(cents / 100).toLocaleString("en-US");
  const c = cents % 100;
  return c ? `${dollars}.${String(c).padStart(2, "0")}` : dollars;
}

/**
 * Dollar input that commits integer cents on blur or Enter. Invalid text is
 * kept visible with an inline message instead of being silently replaced.
 */
export function MoneyField({
  label,
  value,
  onCommit,
  hint,
  size = "md",
  className,
  allowEmpty = false,
  placeholder,
}: {
  label: string;
  value: Cents | null;
  onCommit: (cents: Cents | null) => void;
  hint?: string;
  size?: "md" | "lg";
  className?: string;
  allowEmpty?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const [text, setText] = useState(toText(value));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setText(toText(value));
    setError(null);
  }, [value]);

  function commit() {
    if (!text.trim()) {
      if (allowEmpty) {
        setError(null);
        onCommit(null);
      } else {
        setError("Enter an amount");
      }
      return;
    }
    const cents = parseMoneyInput(text);
    if (cents === null) {
      setError("Use a dollar amount like 1,200 or 1200.50");
      return;
    }
    setError(null);
    onCommit(cents);
  }

  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="block truncate text-[12px] font-medium text-ink-2">
        {label}
      </label>
      <div
        className={cn(
          "mt-1 flex items-center rounded-md border bg-surface transition-[border-color,box-shadow] focus-within:border-ink focus-within:ring-[3px] focus-within:ring-ink/10",
          error ? "border-brick" : "border-input hover:border-ink-3/60"
        )}
      >
        <span className={cn("pl-2.5 text-ink-3", size === "lg" ? "text-xl" : "text-[14px]")}>$</span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          aria-invalid={!!error}
          aria-describedby={error || hint ? `${id}-msg` : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
          className={cn(
            "num w-full min-w-0 bg-transparent pl-1 pr-2.5 font-medium text-ink outline-none placeholder:text-ink-3",
            size === "lg" ? "h-12 text-2xl tracking-[-0.02em]" : "h-9 text-[15px]"
          )}
        />
      </div>
      {(error || hint) && (
        <p id={`${id}-msg`} className={cn("mt-1 text-[12px]", error ? "text-brick" : "text-ink-3")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
