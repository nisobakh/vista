import { describe, expect, it } from "vitest";
import { ingestTransactions, MAX_DATA_ROWS } from "../ingest";

const HEADER = "date\tamount\ttype\tcategory\tdescription";
const tsv = (...rows: string[]) => [HEADER, ...rows].join("\n");
const csv = (...rows: string[]) => ["date,amount,type,category,description", ...rows].join("\n");

// 30 days of minimal valid history so short-history warnings don't muddy other tests.
const filler = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  return `${d}\t100.00\tsale\tfood_sales\tDaily sales`;
});

describe("ingestTransactions — formats", () => {
  it("parses tab- and comma-separated files identically", () => {
    const t = ingestTransactions(tsv("2026-02-01\t100.00\tsale\tfood_sales\tSales", "2026-02-01\t-3.00\texpense\tprocessing_fees\tFees"));
    const c = ingestTransactions(csv("2026-02-01,100.00,sale,food_sales,Sales", "2026-02-01,-3.00,expense,processing_fees,Fees"));
    expect(t.stats.delimiter).toBe("\t");
    expect(c.stats.delimiter).toBe(",");
    expect(c.transactions).toEqual(t.transactions);
  });

  it("handles quoted amounts with thousands separators, a BOM, CRLF and header casing", () => {
    const text = "﻿Date,Amount,Type,Category,Description\r\n2026-02-01,\"-1,800.00\",expense,commissary_rent,\"Rent, monthly\"\r\n";
    const r = ingestTransactions(text);
    expect(r.transactions).toHaveLength(1);
    expect(r.transactions[0]).toMatchObject({ amountCents: -180000, description: "Rent, monthly", classification: "operating_expense" });
  });

  it("accepts files without optional category/description columns", () => {
    const r = ingestTransactions("date,amount,type\n2026-02-01,50,sale");
    expect(r.transactions[0]).toMatchObject({ category: "uncategorized", description: "", amountCents: 5000 });
  });
});

describe("ingestTransactions — classification", () => {
  const r = ingestTransactions(
    tsv(
      "2026-02-01\t395.89\tsale\tfood_sales\tDaily sales",
      "2026-02-01\t-10.29\texpense\tprocessing_fees\tSquare fees",
      "2026-02-01\t-14.70\trefund\trefunds\tCustomer refund",
      "2026-02-01\t-314.28\texpense\tproduce\tRestock",
      "2026-02-02\t385.60\tpayout\tbank_deposit\tSquare deposit",
      "2026-02-02\t-5.00\tfee\tother\tMonthly fee"
    )
  );
  it("separates revenue, refunds, fees, operating expenses and transfers", () => {
    expect(r.transactions.map((t) => t.classification)).toEqual([
      "revenue",
      "processing_fee",
      "refund",
      "operating_expense",
      "transfer",
      "processing_fee",
    ]);
    expect(r.stats.transferRows).toBe(1);
  });
  it("assigns traceable row ids", () => {
    expect(r.transactions[0]).toMatchObject({ id: "row-2", rowNumber: 2 });
    expect(r.transactions[4]).toMatchObject({ id: "row-6" });
  });
  it("treats transfer categories as transfers even when mistyped, with a warning", () => {
    const x = ingestTransactions(tsv(...filler, "2026-02-02\t385.60\tsale\tbank_deposit\tDeposit"));
    expect(x.transactions.at(-1)!.classification).toBe("transfer");
    expect(x.issues.map((i) => i.code)).toContain("classified_as_transfer");
  });
});

describe("ingestTransactions — validation", () => {
  it("reports invalid dates, amounts, types and signs per row without dropping valid rows", () => {
    const r = ingestTransactions(
      tsv(
        ...filler,
        "2026-02-30\t10\tsale\tfood_sales\tBad date",
        "2026-02-01\t10.999\tsale\tfood_sales\tBad amount",
        "2026-02-01\t10\tdonation\tother\tBad type",
        "2026-02-01\t50\texpense\tproduce\tPositive expense",
        "2026-02-01\t-50\tsale\tfood_sales\tNegative sale"
      )
    );
    const codes = r.issues.filter((i) => i.severity === "error").map((i) => i.code);
    expect(codes).toEqual([
      "invalid_date",
      "invalid_amount",
      "invalid_type",
      "sign_mismatch",
      "sign_mismatch",
      "unreadable_file", // file-level: 5 of 35 rows invalid
    ]);
    expect(r.issues.find((i) => i.code === "invalid_date")!.rowNumber).toBe(32);
    expect(r.stats.invalidRows).toBe(5);
    expect(r.transactions).toHaveLength(30);
    expect(r.ok).toBe(false); // 5 of 35 rows (14%) exceeds the 10% limit
  });

  it("accepts a file with a small share of invalid rows and reports them", () => {
    const r = ingestTransactions(tsv(...filler, "2026-02-01\t10.999\tsale\tfood_sales\tBad amount"));
    expect(r.ok).toBe(true);
    expect(r.stats.invalidRows).toBe(1);
  });

  it("rejects the whole file when more than 10% of rows are invalid", () => {
    const r = ingestTransactions(tsv(...filler.slice(0, 8), "bad\t1\tsale\tx\ty", "bad\t1\tsale\tx\ty"));
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code)).toContain("unreadable_file");
  });

  it("fails clearly on a missing required column", () => {
    const r = ingestTransactions("date,total,kind\n2026-02-01,5,sale");
    expect(r.ok).toBe(false);
    expect(r.issues[0]).toMatchObject({ code: "missing_column" });
    expect(r.issues[0].message).toContain("amount");
    expect(r.transactions).toHaveLength(0);
  });

  it("fails on empty, oversized and over-long files", () => {
    expect(ingestTransactions("  \n ").issues[0].code).toBe("empty_file");
    expect(ingestTransactions(tsv(...filler), { maxBytes: 100 }).issues[0].code).toBe("file_too_large");
    expect(ingestTransactions(tsv(...filler), { maxRows: 10 }).issues[0].code).toBe("too_many_rows");
    expect(MAX_DATA_ROWS).toBeGreaterThan(1000);
  });

  it("is not ok when only payouts are present", () => {
    const r = ingestTransactions(tsv("2026-02-02\t385.60\tpayout\tbank_deposit\tDeposit"));
    expect(r.ok).toBe(false);
  });

  it("flags malformed rows with too few columns", () => {
    const r = ingestTransactions(tsv(...filler, "2026-02-01\t10"));
    expect(r.issues.at(-1)).toMatchObject({ code: "malformed_row", rowNumber: 32 });
  });

  it("warns when history is shorter than 4 weeks", () => {
    const r = ingestTransactions(tsv("2026-02-01\t10\tsale\tfood_sales\tSales"));
    expect(r.ok).toBe(true);
    expect(r.issues.map((i) => i.code)).toEqual(["short_history"]);
  });

  it("ignores zero amounts with a warning", () => {
    const r = ingestTransactions(tsv(...filler, "2026-02-01\t0.00\tsale\tfood_sales\tVoid"));
    expect(r.transactions).toHaveLength(30);
    expect(r.issues.map((i) => i.code)).toContain("zero_amount");
  });
});

describe("ingestTransactions — duplicates", () => {
  const rows = [...filler, "2026-02-01\t-314.28\texpense\tproduce\tRestock", "2026-02-01\t-314.28\texpense\tproduce\tRESTOCK "];
  it("keeps identical rows by default, counts them, and flags them for review", () => {
    const r = ingestTransactions(tsv(...rows));
    expect(r.transactions).toHaveLength(32);
    expect(r.stats.duplicateRows).toBe(1);
    expect(r.transactions.at(-1)).toMatchObject({ rowNumber: 33, duplicateOfRow: 32 });
    expect(r.issues.find((i) => i.code === "duplicate_row")).toMatchObject({
      severity: "warning",
      rowNumber: 33,
      relatedRows: [32],
    });
  });
  it("excludes them only when asked (after merchant review)", () => {
    const r = ingestTransactions(tsv(...rows), { duplicatePolicy: "exclude" });
    expect(r.transactions).toHaveLength(31);
    expect(r.issues.find((i) => i.code === "duplicate_row")!.message).toMatch(/excluded/);
  });
  it("does not treat same-amount rows with different descriptions as duplicates", () => {
    const r = ingestTransactions(tsv(...filler, "2026-02-01\t-10\texpense\tsupplies\tNapkins", "2026-02-01\t-10\texpense\tsupplies\tCups"));
    expect(r.stats.duplicateRows).toBe(0);
  });
});
