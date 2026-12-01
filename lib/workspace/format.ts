import { formatCents, type Cents } from "@/lib/finance";

/** "$3,100" — whole dollars for headline figures (rounded toward zero, so never overstated). */
export function dollars(cents: Cents): string {
  const whole = cents < 0 ? Math.ceil(cents / 100) : Math.floor(cents / 100);
  const abs = Math.abs(whole).toLocaleString("en-US");
  return `${cents < 0 ? "−" : ""}$${abs}`;
}

/** "$3,100.00" — exact, for evidence and tables. Uses a true minus sign. */
export function exact(cents: Cents, opts?: { signed?: boolean }): string {
  return formatCents(cents, opts).replace(/^-/, "−");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mar 1" */
export function shortDate(iso: string): string {
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
}

/** "Nov 11, 2025": for history ranges where the year matters. */
export function yearDate(iso: string): string {
  return `${shortDate(iso)}, ${iso.slice(0, 4)}`;
}

/** "Sun, Mar 1" */
export function dayDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return `${DAYS[d]}, ${shortDate(iso)}`;
}

/** Parse a user-typed money string ("1,200", "$1200.50") into cents; null if invalid. */
export function parseMoneyInput(raw: string): Cents | null {
  const s = raw.replace(/[$,\s]/g, "");
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  const cents = Number(w) * 100 + Number(f.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Display name for a bill: drops a leading "Monthly " and capitalises ("Business insurance"). */
export function billName(label: string): string {
  const s = label.replace(/^monthly\s+/i, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Round number axis ticks covering [lo, hi] with about `count` steps. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(lo / step) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 0.001; v += step) out.push(Math.round(v));
  if (out[out.length - 1] < hi) out.push(out[out.length - 1] + step);
  return out;
}
