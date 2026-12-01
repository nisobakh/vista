import type { Cents } from "./money";
import type { IsoDate } from "./dates";

/** Transaction type as it appears in the source file (after normalization). */
export type TransactionType = "sale" | "refund" | "expense" | "fee" | "payout" | "transfer";

/**
 * Accounting classification used by every calculation. See
 * docs/financial-methodology.md for the basis and why payouts are transfers.
 */
export type Classification =
  | "revenue" // gross sales recognised when the sale happens
  | "refund" // money returned to customers (negative)
  | "processing_fee" // card-processing fees (negative)
  | "operating_expense" // every other business outflow (negative)
  | "transfer"; // payouts / moves between the merchant's own accounts — excluded from cash flow

export interface Transaction {
  /** Stable evidence id: "row-<n>" where n is the 1-based record number in the file (header = 1). */
  id: string;
  rowNumber: number;
  date: IsoDate;
  /** Signed: positive = money in, negative = money out. */
  amountCents: Cents;
  type: TransactionType;
  category: string;
  description: string;
  classification: Classification;
  /** Set when this row is identical to an earlier row (kept and flagged for review). */
  duplicateOfRow?: number;
}

export type IssueSeverity = "error" | "warning";

export type IssueCode =
  | "file_too_large"
  | "empty_file"
  | "too_many_rows"
  | "unreadable_file"
  | "missing_column"
  | "malformed_row"
  | "invalid_date"
  | "invalid_amount"
  | "invalid_type"
  | "sign_mismatch"
  | "zero_amount"
  | "duplicate_row"
  | "short_history"
  | "classified_as_transfer";

export interface ValidationIssue {
  severity: IssueSeverity;
  code: IssueCode;
  message: string;
  /** Record number in the file (header = 1), when the issue is about a row. */
  rowNumber?: number;
  field?: string;
  relatedRows?: number[];
}

/** Money that leaves the business on a schedule. `amountCents` is a positive outflow. */
export interface ScheduledObligation {
  id: string;
  label: string;
  amountCents: Cents;
  /** Where the obligation came from — keeps history, assumptions and projections distinct. */
  source: "detected" | "manual";
  schedule: { kind: "monthly"; dayOfMonth: number } | { kind: "once"; date: IsoDate };
  /** Transactions that justify a detected obligation. Empty for manual ones. */
  evidenceIds: string[];
}
