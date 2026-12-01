/**
 * Money is represented as integer cents (a JS number that is always a safe integer).
 * Never do arithmetic on floating-point dollars.
 */
export type Cents = number;

const AMOUNT_BODY = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parse a ledger amount string into integer cents without floating-point math.
 * Accepts: "12", "12.5", "-12.50", "+12.50", "$1,234.56", "-$5.00", "(5.00)".
 * Rejects: more than 2 decimals, exponents, empty strings, stray characters.
 */
export function parseAmountToCents(raw: string): Cents | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;

  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith("-") || s.startsWith("+")) {
    if (negative) return null;
    negative = s.startsWith("-");
    s = s.slice(1).trim();
  }
  if (s.startsWith("$")) s = s.slice(1).trim();

  const match = AMOUNT_BODY.exec(s);
  if (!match) return null;

  const whole = Number(match[1].replace(/,/g, ""));
  const fraction = match[2] ? Number(match[2].padEnd(2, "0")) : 0;
  const cents = whole * 100 + fraction;
  if (!Number.isSafeInteger(cents)) return null;
  return negative && cents !== 0 ? -cents : cents;
}

/** Round half away from zero to an integer number of cents. */
export function roundCents(value: number): Cents {
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  return rounded === 0 ? 0 : rounded;
}

export function sumCents(values: readonly Cents[]): Cents {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/** Apply a percentage change (e.g. -20 for -20%) to an amount, rounded to cents. */
export function applyPercentChange(cents: Cents, percent: number): Cents {
  return roundCents((cents * (100 + percent)) / 100);
}

/** "+$1,234.56" / "-$5.00" / "$0.00" */
export function formatCents(cents: Cents, opts: { signed?: boolean } = {}): string {
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const fraction = String(abs % 100).padStart(2, "0");
  const sign = cents < 0 ? "-" : opts.signed && cents > 0 ? "+" : "";
  return `${sign}$${dollars}.${fraction}`;
}
