import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { nextDueDate, today } from "@/lib/billSchedule";
import { BILL_COLUMNS, errorResponse } from "@/lib/billsServer";
import { recurringBillSchema } from "@/schema/recurringBillSchema";
import { idempotencyKeySchema } from "@/schema/savingsSchema";

export async function GET(req: Request) {
  try {
    const user = await getSession();
    const includeArchived =
      new URL(req.url).searchParams.get("include") === "archived";

    // period_paid: total paid so far towards the current period (next_due_date).
    const bills = await pool.query(
      `SELECT ${BILL_COLUMNS},
         (SELECT COALESCE(SUM(p.amount), 0) FROM bill_payments p
          WHERE p.bill_id = recurring_bills.id
            AND p.period_due_date = recurring_bills.next_due_date) AS period_paid
       FROM recurring_bills
       WHERE user_id = $1 AND ($2 OR is_active)
       ORDER BY is_active DESC, next_due_date ASC`,
      [user.id, includeArchived],
    );

    return Response.json({ success: true, bills: bills.rows });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getSession();
    const result = recurringBillSchema.safeParse(await req.json().catch(() => null));
    if (!result.success) {
      return Response.json(
        { success: false, errors: result.error.flatten() },
        { status: 400 },
      );
    }

    // Becomes the row id, as in POST /api/expenses, so a double submit or a
    // retry after a lost reply stores one bill.
    const key = idempotencyKeySchema.safeParse(
      req.headers.get("idempotency-key") ?? undefined,
    );
    if (!key.success) {
      return Response.json(
        { success: false, error: "Idempotency-Key must be a UUID v4" },
        { status: 400 },
      );
    }
    const id = key.data ?? crypto.randomUUID();

    const { name, category, amount, frequency, startDate } = result.data;
    const bill = await pool.query(
      `INSERT INTO recurring_bills
         (id, user_id, name, category, amount, frequency, start_date, next_due_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO NOTHING
       RETURNING ${BILL_COLUMNS}`,
      [
        id,
        user.id,
        name,
        category || null,
        amount,
        frequency,
        startDate,
        nextDueDate(startDate, frequency, today()),
      ],
    );

    if (bill.rows.length > 0) {
      return Response.json({ success: true, bill: bill.rows[0] }, { status: 201 });
    }

    const existing = await pool.query(
      `SELECT ${BILL_COLUMNS} FROM recurring_bills WHERE id = $1 AND user_id = $2`,
      [id, user.id],
    );
    if (existing.rows.length > 0) {
      return Response.json({ success: true, replayed: true, bill: existing.rows[0] });
    }
    return Response.json(
      { success: false, error: "Idempotency key conflict" },
      { status: 409 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
