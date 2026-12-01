import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { applyPercentChange, formatCents, parseAmountToCents, roundCents } from "../money";
import { addDays, dayOfWeek, daysBetween, eachDay, normalizeDate } from "../dates";

describe("parseAmountToCents", () => {
  it.each([
    ["12", 1200],
    ["12.5", 1250],
    ["-12.50", -1250],
    ["+0.01", 1],
    ["$1,234.56", 123456],
    ["-$5.00", -500],
    ["(5.00)", -500],
    ["0.1", 10],
    ["-0", 0],
    [" 395.89 ", 39589],
  ])("%s → %d", (raw, cents) => {
    expect(parseAmountToCents(raw)).toBe(cents);
  });

  it.each(["", "abc", "1.234", "1e3", "12,34", "--5", "5-", "$", "1,2345.00", "NaN", "Infinity"])(
    "rejects %j",
    (raw) => expect(parseAmountToCents(raw)).toBeNull()
  );

  it("avoids floating-point error (0.1 + 0.2 style)", () => {
    expect(parseAmountToCents("0.10")! + parseAmountToCents("0.20")!).toBe(30);
    // The legacy float path: 395.89 - 10.29 = 385.59999999999997
    expect(parseAmountToCents("395.89")! + parseAmountToCents("-10.29")!).toBe(38560);
  });

  it("round-trips any safe cent amount through formatCents", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e13, max: 1e13 }), (c) => {
        expect(parseAmountToCents(formatCents(c))).toBe(c);
      })
    );
  });
});

describe("money helpers", () => {
  it("rounds half away from zero and never returns -0", () => {
    expect(roundCents(0.5)).toBe(1);
    expect(roundCents(-0.5)).toBe(-1);
    expect(Object.is(roundCents(-0.4), 0)).toBe(true);
  });
  it("applies percentage changes in cents", () => {
    expect(applyPercentChange(10000, -20)).toBe(8000);
    expect(applyPercentChange(333, 10)).toBe(366); // 366.3
    expect(applyPercentChange(10000, -100)).toBe(0);
  });
  it("formats", () => {
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(-500)).toBe("-$5.00");
    expect(formatCents(5844, { signed: true })).toBe("+$58.44");
  });
});

describe("dates", () => {
  it("normalizes ISO and US month-first dates", () => {
    expect(normalizeDate("2026-02-07")).toBe("2026-02-07");
    expect(normalizeDate("2/7/2026")).toBe("2026-02-07");
    expect(normalizeDate("12/31/2025")).toBe("2025-12-31");
  });
  it("rejects impossible or ambiguous formats", () => {
    expect(normalizeDate("2026-02-29")).toBeNull();
    expect(normalizeDate("2026-13-01")).toBeNull();
    expect(normalizeDate("31/12/2025")).toBeNull();
    expect(normalizeDate("2026/02/07")).toBeNull();
    expect(normalizeDate("Feb 7 2026")).toBeNull();
    expect(normalizeDate("2024-02-29")).toBe("2024-02-29"); // leap year
  });
  it("does calendar arithmetic across month, year and DST boundaries", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2025-12-31", 1)).toBe("2026-01-01");
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09"); // US DST starts 2026-03-08
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02"); // US DST ends
    expect(daysBetween("2025-11-11", "2026-02-07")).toBe(88);
    expect(eachDay("2026-02-27", "2026-03-02")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  });
  it("knows weekdays", () => {
    expect(dayOfWeek("2026-02-07")).toBe(6); // Saturday
    expect(dayOfWeek("2026-02-09")).toBe(1); // Monday
  });
});
