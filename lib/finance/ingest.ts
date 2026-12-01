import Papa from "papaparse";
import { z } from "zod";
import { normalizeDate, daysBetween, type IsoDate } from "./dates";
import { parseAmountToCents } from "./money";
import type {
  Classification,
  Transaction,
  TransactionType,
  ValidationIssue,
} from "./types";

export const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB ≈ 30k+ ledger rows; far above 90 days for one merchant
export const MAX_DATA_ROWS = 20_000;
export const MIN_HISTORY_DAYS = 28;
/** Above this share of invalid rows the file as a whole is rejected. */
export const MAX_INVALID_ROW_SHARE = 0.1;

const COLUMN_ALIASES = {
  date: ["date", "transaction date"],
  amount: ["amount"],
  type: ["type", "transaction type"],
  category: ["category"],
  description: ["description", "memo", "details"],
} as const;
type Column = keyof typeof COLUMN_ALIASES;
const REQUIRED_COLUMNS: Column[] = ["date", "amount", "type"];

const TYPE_ALIASES: Record<string, TransactionType> = {
  sale: "sale",
  sales: "sale",
  refund: "refund",
  refunds: "refund",
  expense: "expense",
  expenses: "expense",
  fee: "fee",
  fees: "fee",
  payout: "payout",
  payouts: "payout",
  deposit: "payout",
  transfer: "transfer",
};

const FEE_CATEGORIES = new Set(["processing_fees", "processing_fee", "fees", "card_fees"]);
const TRANSFER_CATEGORIES = new Set(["bank_deposit", "transfer", "owner_transfer"]);

/** Zod schema for one row after header mapping. Produces typed, normalized values. */
const RowSchema = z
  .object({
    date: z.string().transform((v, ctx) => {
      const d = normalizeDate(v);
      if (!d) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `"${v}" is not a valid date (use YYYY-MM-DD or MM/DD/YYYY)`,
        });
        return z.NEVER;
      }
      return d;
    }),
    amount: z.string().transform((v, ctx) => {
      const c = parseAmountToCents(v);
      if (c === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `"${v}" is not a valid amount (up to 2 decimal places)`,
        });
        return z.NEVER;
      }
      return c;
    }),
    type: z.string().transform((v, ctx) => {
      const t = TYPE_ALIASES[v.trim().toLowerCase()];
      if (!t) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `"${v}" is not a supported type (sale, refund, expense, fee, payout, transfer)`,
        });
        return z.NEVER;
      }
      return t;
    }),
    category: z.string().transform((v) => v.trim().toLowerCase() || "uncategorized"),
    description: z.string().transform((v) => v.trim()),
  });

const FIELD_TO_CODE = {
  date: "invalid_date",
  amount: "invalid_amount",
  type: "invalid_type",
} as const;

export function classify(type: TransactionType, category: string): Classification {
  if (type === "payout" || type === "transfer" || TRANSFER_CATEGORIES.has(category)) return "transfer";
  if (type === "sale") return "revenue";
  if (type === "refund") return "refund";
  if (type === "fee" || FEE_CATEGORIES.has(category)) return "processing_fee";
  return "operating_expense";
}

/** Expected sign per classification. Transfers may move either way. */
function signProblem(c: Classification, cents: number): string | null {
  if (c === "revenue" && cents < 0) return "sales must be positive (money in)";
  if (c !== "revenue" && c !== "transfer" && cents > 0)
    return `${c.replace("_", " ")}s must be negative (money out)`;
  return null;
}

export interface IngestOptions {
  maxBytes?: number;
  maxRows?: number;
  /**
   * Rows identical to an earlier row can be real (two identical produce runs on
   * one day) or an export glitch. Default "keep": they are counted and flagged
   * for the merchant to review; "exclude" drops them after review.
   */
  duplicatePolicy?: "exclude" | "keep";
}

export interface IngestResult {
  /** True when there are no blocking errors and at least one usable transaction. */
  ok: boolean;
  transactions: Transaction[];
  issues: ValidationIssue[];
  stats: {
    delimiter: string | null;
    dataRows: number;
    validRows: number;
    invalidRows: number;
    duplicateRows: number;
    transferRows: number;
    dateRange: { start: IsoDate; end: IsoDate; days: number } | null;
  };
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function fatal(issue: ValidationIssue, delimiter: string | null = null): IngestResult {
  return {
    ok: false,
    transactions: [],
    issues: [issue],
    stats: {
      delimiter,
      dataRows: 0,
      validRows: 0,
      invalidRows: 0,
      duplicateRows: 0,
      transferRows: 0,
      dateRange: null,
    },
  };
}

/**
 * Parse and validate a comma-, tab-, semicolon- or pipe-separated ledger.
 * Never throws on bad input and never substitutes other data: problems are
 * returned as issues, and `ok` is false when nothing trustworthy remains.
 */
export function ingestTransactions(text: string, options: IngestOptions = {}): IngestResult {
  const maxBytes = options.maxBytes ?? MAX_FILE_BYTES;
  const maxRows = options.maxRows ?? MAX_DATA_ROWS;
  const duplicatePolicy = options.duplicatePolicy ?? "keep";

  const size = byteLength(text);
  if (size > maxBytes) {
    return fatal({
      severity: "error",
      code: "file_too_large",
      message: `File is ${(size / 1024 / 1024).toFixed(1)} MB; the limit is ${(maxBytes / 1024 / 1024).toFixed(1)} MB.`,
    });
  }
  const cleaned = text.replace(/^﻿/, "");
  if (!cleaned.trim()) {
    return fatal({ severity: "error", code: "empty_file", message: "The file is empty." });
  }

  const parsed = Papa.parse<string[]>(cleaned, {
    header: false,
    skipEmptyLines: false,
    delimitersToGuess: [",", "\t", ";", "|"],
  });
  const delimiter = parsed.meta.delimiter ?? null;
  const records = parsed.data;

  // Header
  const header = (records[0] ?? []).map((h) => String(h).trim().toLowerCase());
  const columnIndex: Partial<Record<Column, number>> = {};
  for (const col of Object.keys(COLUMN_ALIASES) as Column[]) {
    const idx = header.findIndex((h) => (COLUMN_ALIASES[col] as readonly string[]).includes(h));
    if (idx >= 0) columnIndex[col] = idx;
  }
  const missing = REQUIRED_COLUMNS.filter((c) => columnIndex[c] === undefined);
  if (missing.length) {
    return fatal(
      {
        severity: "error",
        code: "missing_column",
        message: `Missing required column(s): ${missing.join(", ")}. Expected a header row with date, amount, type (category and description optional).`,
      },
      delimiter
    );
  }

  const issues: ValidationIssue[] = [];
  const transactions: Transaction[] = [];
  const seen = new Map<string, number>();
  let dataRows = 0;
  let invalidRows = 0;
  let duplicateRows = 0;
  let transferRows = 0;

  const parseErrorRows = new Set(
    parsed.errors.filter((e) => e.type !== "Delimiter" && e.row !== undefined).map((e) => e.row as number)
  );

  for (let i = 1; i < records.length; i++) {
    const record = records[i];
    const rowNumber = i + 1;
    if (record.every((cell) => !String(cell ?? "").trim())) continue; // blank line
    dataRows++;
    if (dataRows > maxRows) {
      return fatal(
        {
          severity: "error",
          code: "too_many_rows",
          message: `File has more than ${maxRows.toLocaleString()} rows.`,
        },
        delimiter
      );
    }
    if (parseErrorRows.has(i) || record.length < header.length) {
      invalidRows++;
      issues.push({
        severity: "error",
        code: "malformed_row",
        rowNumber,
        message: `Row ${rowNumber} has ${record.length} column(s); the header has ${header.length}.`,
      });
      continue;
    }

    const cell = (c: Column) => (columnIndex[c] === undefined ? "" : String(record[columnIndex[c]!] ?? ""));
    const result = RowSchema.safeParse({
      date: cell("date"),
      amount: cell("amount"),
      type: cell("type"),
      category: cell("category"),
      description: cell("description"),
    });
    if (!result.success) {
      invalidRows++;
      for (const e of result.error.issues) {
        const field = String(e.path[0]) as keyof typeof FIELD_TO_CODE;
        issues.push({
          severity: "error",
          code: FIELD_TO_CODE[field] ?? "malformed_row",
          rowNumber,
          field,
          message: `Row ${rowNumber}: ${e.message}`,
        });
      }
      continue;
    }

    const row = result.data;
    if (row.amount === 0) {
      issues.push({
        severity: "warning",
        code: "zero_amount",
        rowNumber,
        message: `Row ${rowNumber} has a zero amount and was ignored.`,
      });
      continue;
    }
    const classification = classify(row.type, row.category);
    const problem = signProblem(classification, row.amount);
    if (problem) {
      invalidRows++;
      issues.push({
        severity: "error",
        code: "sign_mismatch",
        rowNumber,
        field: "amount",
        message: `Row ${rowNumber}: ${problem}.`,
      });
      continue;
    }

    const key = [row.date, row.amount, row.type, row.category, row.description.toLowerCase()].join("|");
    const firstRow = seen.get(key);
    let duplicateOfRow: number | undefined;
    if (firstRow !== undefined) {
      duplicateOfRow = firstRow;
      duplicateRows++;
      issues.push({
        severity: "warning",
        code: "duplicate_row",
        rowNumber,
        relatedRows: [firstRow],
        message:
          duplicatePolicy === "exclude"
            ? `Row ${rowNumber} is an exact duplicate of row ${firstRow} and was excluded.`
            : `Row ${rowNumber} is identical to row ${firstRow}. It is still counted; exclude it if it is a duplicate.`,
      });
      if (duplicatePolicy === "exclude") continue;
    } else {
      seen.set(key, rowNumber);
    }

    if (classification === "transfer") {
      transferRows++;
      if (row.type !== "payout" && row.type !== "transfer") {
        issues.push({
          severity: "warning",
          code: "classified_as_transfer",
          rowNumber,
          message: `Row ${rowNumber} is typed "${row.type}" but its category "${row.category}" marks it as a transfer, so it is excluded from cash flow.`,
        });
      }
    }

    transactions.push({
      id: `row-${rowNumber}`,
      rowNumber,
      date: row.date,
      amountCents: row.amount,
      type: row.type,
      category: row.category,
      description: row.description,
      classification,
      ...(duplicateOfRow !== undefined ? { duplicateOfRow } : {}),
    });
  }

  transactions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.rowNumber - b.rowNumber));

  let dateRange: IngestResult["stats"]["dateRange"] = null;
  if (transactions.length) {
    const start = transactions[0].date;
    const end = transactions[transactions.length - 1].date;
    dateRange = { start, end, days: daysBetween(start, end) + 1 };
    if (dateRange.days < MIN_HISTORY_DAYS) {
      issues.push({
        severity: "warning",
        code: "short_history",
        message: `Only ${dateRange.days} day(s) of history. Forecasts need at least ${MIN_HISTORY_DAYS} days to reflect weekly patterns.`,
      });
    }
  }

  if (dataRows > 0 && invalidRows / dataRows > MAX_INVALID_ROW_SHARE) {
    issues.push({
      severity: "error",
      code: "unreadable_file",
      message: `${invalidRows} of ${dataRows} rows are invalid (over ${MAX_INVALID_ROW_SHARE * 100}%). Fix the file before relying on any numbers from it.`,
    });
  }

  const hasBlocking = issues.some((i) => i.severity === "error" && !i.rowNumber);
  const usable = transactions.some((t) => t.classification !== "transfer");
  if (!usable && !hasBlocking) {
    issues.push({
      severity: "error",
      code: "unreadable_file",
      message: "No usable sales or expense rows were found.",
    });
  }

  return {
    ok: !hasBlocking && usable,
    transactions,
    issues,
    stats: {
      delimiter,
      dataRows,
      validRows: transactions.length,
      invalidRows,
      duplicateRows,
      transferRows,
      dateRange,
    },
  };
}
