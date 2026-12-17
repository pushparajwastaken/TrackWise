/**
 * A row in `expenses` is money out ("expense") or money in ("income"). The
 * amount is always positive; only the type says which way it moved. Keep in
 * sync with db/migrations/20261212_expense_type.up.sql.
 */
export const ENTRY_TYPES = ["expense", "income"] as const;

export type EntryType = (typeof ENTRY_TYPES)[number];

/** What users see for each type. */
export const ENTRY_TYPE_LABELS: Readonly<Record<EntryType, string>> = {
  expense: "Spent",
  income: "Received",
};
