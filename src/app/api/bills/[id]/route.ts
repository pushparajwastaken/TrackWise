import { z } from "zod";
import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { nextDueDate, today } from "@/lib/billSchedule";
import { BILL_COLUMNS, errorResponse, notFound } from "@/lib/billsServer";
import { recurringBillSchema } from "@/schema/recurringBillSchema";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return notFound();

    const result = recurringBillSchema.safeParse(await req.json().catch(() => null));
    if (!result.success) {
      return Response.json(
        { success: false, errors: result.error.flatten() },
        { status: 400 },
      );
    }

    const { name, category, amount, frequency, startDate } = result.data;
    // next_due_date is only recalculated when the schedule itself changes;
    // in SET, column references read the row's values from before the update.
    const bill = await pool.query(
      `UPDATE recurring_bills SET
         name = $1,
         category = $2,
         amount = $3,
         next_due_date = CASE
           WHEN frequency IS DISTINCT FROM $4 OR start_date IS DISTINCT FROM $5::date
           THEN $6::date ELSE next_due_date END,
         frequency = $4,
         start_date = $5,
         updated_at = now()
       WHERE id = $7 AND user_id = $8 AND is_active
       RETURNING ${BILL_COLUMNS}`,
      [
        name,
        category || null,
        amount,
        frequency,
        startDate,
        nextDueDate(startDate, frequency, today()),
        id,
        user.id,
      ],
    );

    if (bill.rows.length === 0) return notFound();
    return Response.json({ success: true, bill: bill.rows[0] });
  } catch (error) {
    return errorResponse(error);
  }
}

// Archives rather than deletes, so history linked to the bill is preserved.
export async function DELETE(_req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return notFound();

    const bill = await pool.query(
      `UPDATE recurring_bills SET is_active = FALSE, updated_at = now()
       WHERE id = $1 AND user_id = $2 AND is_active
       RETURNING ${BILL_COLUMNS}`,
      [id, user.id],
    );

    if (bill.rows.length === 0) return notFound();
    return Response.json({ success: true, bill: bill.rows[0] });
  } catch (error) {
    return errorResponse(error);
  }
}
