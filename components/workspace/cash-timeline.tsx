"use client";

import { useEffect, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from "recharts";
import type { ChartRow } from "@/lib/workspace/model";
import { billName, dayDate, dollars, niceTicks, shortDate } from "@/lib/workspace/format";
import type { Cents } from "@/lib/finance";

const INK = "hsl(var(--ink))";
const INK2 = "hsl(var(--ink-2))";
const INK3 = "hsl(var(--ink-3))";
const BRICK = "hsl(var(--brick))";
const FOREST = "hsl(var(--forest))";
const RULE = "hsl(var(--rule))";
const BRAND = "hsl(var(--brand))";
const SURFACE = "hsl(var(--surface))";

function axisDollars(v: number) {
  const abs = Math.abs(v);
  const s = abs >= 1000 ? `$${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}k` : `$${abs}`;
  return v < 0 ? `−${s}` : s;
}

type Plot = ChartRow & { b: number; d: number; before: number; cost: [number, number] | null; short: [number, number] };

function TimelineTooltip({ active, payload, reserveCents, showBefore }: TooltipProps<number, string> & { reserveCents: Cents; showBefore: boolean }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload as Plot;
  const below = row.downside < reserveCents;
  return (
    <div className="shadow-pop min-w-[232px] rounded-lg border border-rule bg-surface px-3 py-2.5 text-[12px]">
      <p className="font-semibold text-ink">{dayDate(row.date)}</p>
      <dl className="num mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1">
        <span aria-hidden className="h-0.5 w-3 rounded bg-ink" />
        <dt className="text-ink-2">Normal sales</dt>
        <dd className="text-right font-medium text-ink">{dollars(row.baseline)}</dd>
        <span aria-hidden className="w-3 border-t-2 border-dotted border-ink-3" />
        <dt className="text-ink-2">Weak sales</dt>
        <dd className={`text-right font-medium ${row.downside < 0 ? "text-brick" : "text-ink"}`}>{dollars(row.downside)}</dd>
        {showBefore && row.baselineBefore !== row.baseline && (
          <>
            <span aria-hidden className="h-2 w-3 rounded-[2px] bg-brand" />
            <dt className="text-ink-2">Cost of this decision</dt>
            <dd className="text-right font-medium text-ink">−{dollars(row.baselineBefore - row.baseline)}</dd>
          </>
        )}
      </dl>
      {below && (
        <p className="mt-2 rounded-[4px] bg-brick-bg px-1.5 py-1 font-medium text-brick">
          {row.downside < 0 ? "Overdrawn" : `${dollars(reserveCents - row.downside)} under your reserve`} if sales run weak
        </p>
      )}
      {(row.bills.length > 0 || row.purchase) && (
        <ul className="mt-2 space-y-0.5 border-t border-rule pt-2 text-ink-2">
          {row.bills.map((b) => (
            <li key={b.label} className="flex justify-between gap-4">
              <span>{billName(b.label)}</span>
              <span className="num">−{dollars(b.amountCents)}</span>
            </li>
          ))}
          {row.purchase && (
            <li className="flex justify-between gap-4 font-medium text-ink">
              <span>{row.purchase.label}</span>
              <span className="num">−{dollars(row.purchase.amountCents)}</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** A filled label for reference lines: Recharts passes the line's viewBox. */
function pill(
  text: string,
  opts: { fill: string; color: string; align?: "left" | "right"; y?: "top" | "bottom" | "above"; dy?: number; at?: "start" | "end" }
) {
  return function Pill(props: { viewBox?: { x: number; y: number; width?: number; height?: number } }): React.ReactElement<SVGElement> {
    const vb = props.viewBox;
    if (!vb) return <g />;
    const w = Math.round(text.length * 6.4 + 14);
    const h = 20;
    // Vertical lines: beside the line. Horizontal lines (at): at the start or end of the plot, just above the line.
    const x = opts.at === "end" ? vb.x + (vb.width ?? 0) - w - 2 : opts.at === "start" ? vb.x + 2 : opts.align === "right" ? vb.x - w - 4 : vb.x + 4;
    const y =
      (opts.y === "above" ? vb.y - h - 4 : opts.y === "bottom" ? vb.y + (vb.height ?? 0) - h - 6 : vb.y + 6) + (opts.dy ?? 0);
    return (
      <g pointerEvents="none">
        <rect x={x} y={y} width={w} height={h} rx={4} fill={opts.fill} />
        <text x={x + 7} y={y + 14} fill={opts.color} fontSize={11.5} fontWeight={600} style={{ fontVariantNumeric: "tabular-nums" }}>
          {text}
        </text>
      </g>
    );
  };
}

/** The lowest point's label: a pill beside or under the dot, so it reads over lines and markers. Red only below the reserve. */
function lowestLabel(text: string, below: boolean, side: "left" | "right" | "below") {
  return function LowestLabel(props: { viewBox?: { x: number; y: number; width?: number; height?: number } }): React.ReactElement<SVGElement> {
    const vb = props.viewBox;
    if (!vb) return <g />;
    const cx = vb.x + (vb.width ?? 0) / 2;
    const cy = vb.y + (vb.height ?? 0) / 2;
    const w = Math.round(text.length * 6.3 + 14);
    const h = 20;
    const x = side === "right" ? cx + 10 : side === "left" ? cx - w - 10 : cx - w / 2;
    const y = side === "below" ? cy + 10 : cy - h / 2;
    return (
      <g pointerEvents="none">
        <rect x={x} y={y} width={w} height={h} rx={4} fill={below ? "hsl(var(--brick-bg))" : SURFACE} stroke={below ? BRICK : RULE} strokeOpacity={below ? 0.35 : 1} />
        <text x={x + 7} y={y + 14} fill={below ? BRICK : INK} fontSize={11.5} fontWeight={600} style={{ fontVariantNumeric: "tabular-nums" }}>
          {text}
        </text>
      </g>
    );
  };
}

export interface CashTimelineProps {
  rows: ChartRow[];
  reserveCents: Cents;
  startingBalanceCents: Cents;
  asOf: string;
  showBefore: boolean;
  lowest: { cents: Cents; date: string };
  /** First date the full purchase keeps the reserve, when the chosen date doesn't. */
  fitsFrom?: string | null;
  onPickDate?: (date: string) => void;
  className?: string;
}

/**
 * The signature view: 30 days of projected cash. Normal and weak sales are two
 * scenarios (never a confidence band). The decision's cost is the wedge
 * between the before and after lines, the reserve is a floor, and any day the
 * weak-sales line falls under it is filled. Values are the engine's ending
 * balances; nothing is smoothed or interpolated.
 */
export function CashTimeline({
  rows,
  reserveCents,
  startingBalanceCents,
  asOf,
  showBefore,
  lowest,
  fitsFrom,
  onPickDate,
  className = "h-[300px] sm:h-[400px] xl:h-[440px]",
}: CashTimelineProps) {
  const reserve = reserveCents / 100;
  const data: Plot[] = [
    { date: asOf, baseline: startingBalanceCents, downside: startingBalanceCents, baselineBefore: startingBalanceCents, bills: [], purchase: null },
    ...rows,
  ].map((r) => {
    const b = r.baseline / 100;
    const d = r.downside / 100;
    const before = r.baselineBefore / 100;
    return {
      ...r,
      b,
      d,
      before,
      cost: showBefore ? [b, before] : null,
      short: [Math.min(d, reserve), reserve],
    };
  });
  const values = data.flatMap((r) => [r.b, r.d, r.before]);
  // Axis covers the data and the reserve (not forced to $0, which would flatten the lines).
  const yTicks = niceTicks(Math.min(...values, reserve), Math.max(...values, reserve), 6);
  const domain: [number, number] = [yTicks[0], yTicks[yTicks.length - 1]];
  const ticks = data.filter((_, i) => i % 7 === 0).map((r) => r.date);

  const [compact, setCompact] = useState(false);
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setCompact(mq.matches);
    update();
    mq.addEventListener("change", update);
    // Lines glide to new values when the scenario changes (not on first paint); off for reduced motion.
    const t = setTimeout(() => setAnimate(!window.matchMedia("(prefers-reduced-motion: reduce)").matches), 600);
    return () => {
      mq.removeEventListener("change", update);
      clearTimeout(t);
    };
  }, []);
  const anim = { isAnimationActive: animate, animationDuration: 320, animationEasing: "ease-out" as const };

  const purchaseRow = rows.find((r) => r.purchase);
  const purchaseIndex = purchaseRow ? rows.indexOf(purchaseRow) : -1;
  const lowestIndex = data.findIndex((r) => r.date === lowest.date);
  const bigBills = rows.flatMap((r) => r.bills.filter((b) => Math.abs(b.amountCents) >= 30_000).map((b) => ({ date: r.date, ...b })));
  const lowBelow = lowest.cents < reserveCents;
  const lowLabel = `Lowest ${dollars(lowest.cents)} · ${shortDate(lowest.date)}`;

  return (
    <div className={`w-full select-none ${className}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 34, right: 8, bottom: 0, left: 0 }}
          onClick={(s) => {
            const label = s?.activeLabel as string | undefined;
            if (label && label !== asOf && onPickDate) onPickDate(label);
          }}
          style={{ cursor: onPickDate ? "crosshair" : "default" }}
        >
          <CartesianGrid vertical={false} stroke={RULE} />
          <XAxis
            dataKey="date"
            ticks={ticks}
            tickFormatter={(d: string) => (d === asOf ? "Today" : shortDate(d))}
            tick={{ fill: INK3, fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: RULE }}
            interval={0}
            tickMargin={8}
          />
          <YAxis
            domain={domain}
            ticks={yTicks}
            tickFormatter={axisDollars}
            tick={{ fill: INK3, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={54}
          />

          {/* Overdrawn territory, only when the axis reaches below $0. */}
          {domain[0] < 0 && (
            <>
              <ReferenceArea y1={domain[0]} y2={0} fill={BRICK} fillOpacity={0.06} ifOverflow="hidden" />
              <ReferenceLine y={0} stroke={BRICK} strokeWidth={1} label={pill("$0 · overdrawn below", { fill: "hsl(var(--brick-bg))", color: BRICK, y: "above", at: "end", dy: 24 })} />
            </>
          )}

          {/* Reserve floor. */}
          <ReferenceLine
            y={reserve}
            stroke={INK2}
            strokeDasharray="3 3"
            strokeWidth={1}
            label={pill(`Reserve ${dollars(reserveCents)}`, { fill: "hsl(var(--sunk))", color: INK2, y: "above", at: "end" })}
          />

          {/* Bills on their due dates. */}
          {bigBills.map((b) => (
            <ReferenceLine
              key={`${b.date}-${b.label}`}
              x={b.date}
              stroke={RULE}
              strokeWidth={1}
              label={{
                value: compact ? `−${dollars(b.amountCents)}` : `${billName(b.label)} −${dollars(b.amountCents)}`,
                position: "top",
                fill: INK3,
                fontSize: 11,
              }}
            />
          ))}

          {/* The earliest date the full amount fits, when the chosen date doesn't. */}
          {fitsFrom && (
            <ReferenceLine
              x={fitsFrom}
              stroke={FOREST}
              strokeWidth={1.5}
              strokeDasharray="2 3"
              label={pill(`Fits from ${shortDate(fitsFrom)}`, { fill: "hsl(var(--forest-bg))", color: FOREST, align: "left", dy: 26 })}
            />
          )}

          {/* Days under the reserve if sales run weak. */}
          <Area dataKey="short" type="linear" stroke="none" fill={BRICK} fillOpacity={0.22} {...anim} activeDot={false} />
          {/* The decision's cost: the wedge between cash before and after it. */}
          {showBefore && <Area dataKey="cost" type="linear" stroke="none" fill={BRAND} fillOpacity={0.24} {...anim} activeDot={false} />}
          {showBefore && <Line dataKey="before" type="linear" stroke="hsl(var(--brand-ink))" strokeOpacity={0.7} strokeWidth={1} strokeDasharray="2 3" dot={false} {...anim} name="Before this decision" activeDot={false} />}
          <Line dataKey="d" type="linear" stroke={INK3} strokeWidth={1.75} strokeDasharray="1 3.5" strokeLinecap="round" dot={false} {...anim} name="Weak sales" activeDot={{ r: 3, fill: INK3, stroke: SURFACE, strokeWidth: 1.5 }} />
          <Line dataKey="b" type="linear" stroke={INK} strokeWidth={2.25} dot={false} {...anim} name="Normal sales" activeDot={{ r: 4, fill: INK, stroke: SURFACE, strokeWidth: 2 }} />

          {purchaseRow?.purchase && (
            <ReferenceLine
              x={purchaseRow.date}
              stroke={INK}
              strokeWidth={1.25}
              label={pill(
                compact ? `−${dollars(purchaseRow.purchase.amountCents)}` : `${purchaseRow.purchase.label} −${dollars(purchaseRow.purchase.amountCents)}`,
                // Keep the label inside the plot: right of the line early in the month, left of it late.
                { fill: BRAND, color: INK, align: purchaseIndex < rows.length * 0.6 ? "left" : "right", dy: 0 }
              )}
            />
          )}

          <ReferenceDot
            x={lowest.date}
            y={lowest.cents / 100}
            r={4.5}
            fill={lowBelow ? BRICK : SURFACE}
            stroke={lowBelow ? BRICK : INK}
            strokeWidth={2}
            label={lowestLabel(lowLabel, lowBelow, lowestIndex < 4 ? "right" : lowestIndex > rows.length - 6 ? "left" : "below")}
          />
          <Tooltip
            content={<TimelineTooltip reserveCents={reserveCents} showBefore={showBefore} />}
            cursor={{ stroke: INK, strokeOpacity: 0.25, strokeWidth: 1 }}
            isAnimationActive={false}
            wrapperStyle={{ outline: "none" }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
