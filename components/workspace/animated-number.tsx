"use client";

import { useEffect, useRef, useState } from "react";
import { dollars } from "@/lib/workspace/format";

/**
 * Whole-dollar figure that eases to a new value over 280ms so a change in the
 * scenario reads as movement. The final value is always the engine's exact
 * figure; intermediate frames are visual only and hidden from assistive tech.
 */
export function AnimatedDollars({ cents, className }: { cents: number; className?: string }) {
  const [shown, setShown] = useState(cents);
  const from = useRef(cents);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = from.current;
    if (reduce || start === cents) {
      from.current = cents;
      setShown(cents);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 280);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = k === 1 ? cents : Math.round(start + (cents - start) * eased);
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cents]);
  return (
    <span className={className}>
      <span aria-hidden>{dollars(shown)}</span>
      <span className="sr-only">{dollars(cents)}</span>
    </span>
  );
}
