// Shared by the /api/bills routes (server only).
import { toErrorResponse } from "@/lib/apiError";

// Dates are cast to text so they reach the client as plain YYYY-MM-DD,
// unaffected by the server's timezone.
export const BILL_COLUMNS = `id, name, category, amount, frequency,
  start_date::text AS start_date, next_due_date::text AS next_due_date,
  is_active, created_at, updated_at`;

export const PAYMENT_COLUMNS = `id, bill_id, amount, paid_on::text AS paid_on,
  period_due_date::text AS period_due_date, status, note, created_at`;

export const notFound = () =>
  Response.json({ success: false, error: "Bill not found" }, { status: 404 });

export const errorResponse = (error: unknown) => toErrorResponse(error, "/api/bills");
