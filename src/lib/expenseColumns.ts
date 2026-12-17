import type { EntryType } from "./entryType.ts";

/**
 * The expense columns every API response returns. Dates come back as
 * 'YYYY-MM-DD' text and amounts as exact 2-decimal text, so neither passes
 * through a JS Date (day shifts) nor a float. Qualify ORDER BY with the table
 * name (expenses.expense_date) to sort by the DATE column, not this text alias.
 */
export const EXPENSE_COLUMNS = `
  id,
  type,
  category,
  round(amount::numeric, 2)::text AS amount,
  description,
  to_char(expense_date, 'YYYY-MM-DD') AS expense_date`;

/** Shape of a row selected with EXPENSE_COLUMNS. */
export type ExpenseRow = {
  id: string;
  type: EntryType;
  category: string;
  amount: string;
  description: string | null;
  expense_date: string;
};
