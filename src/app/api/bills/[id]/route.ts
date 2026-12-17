import { z } from "zod";
import { getSession } from "@/lib/checkSession";
import { pool, withTransaction } from "@/lib/db";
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
    // Locks the bill row like a payment does, so an edit and a payment made at
    // the same moment cannot disagree about which period is open.
    const bill = await withTransaction(async (client) => {
      const current = await client.query(
        `SELECT frequency, start_date::text AS start_date, next_due_date::text AS next_due_date
         FROM recurring_bills
         WHERE id = $1 AND user_id = $2 AND is_active
         FOR UPDATE`,
        [id, user.id],
      );
      if (current.rows.length === 0) return null;

      // next_due_date is only recalculated when the schedule itself changes.
      const previous = current.rows[0];
      const scheduleChanged =
        previous.frequency !== frequency || previous.start_date !== startDate;
      const dueDate: string = scheduleChanged
        ? nextDueDate(startDate, frequency, today())
        : previous.next_due_date;

      // Part payments follow the open period to its new due date; otherwise the
      // bill would show nothing paid. Skipped if that date already has payments
      // of its own, so a settled period is never mixed with an open one.
      if (dueDate !== previous.next_due_date) {
        await client.query(
          `UPDATE bill_payments SET period_due_date = $1
           WHERE bill_id = $2 AND period_due_date = $3
             AND NOT EXISTS (
               SELECT 1 FROM bill_payments WHERE bill_id = $2 AND period_due_date = $1
             )`,
          [dueDate, id, previous.next_due_date],
        );
      }

      const updated = await client.query(
        `UPDATE recurring_bills SET
           name = $1, category = $2, amount = $3, frequency = $4,
           start_date = $5, next_due_date = $6, updated_at = now()
         WHERE id = $7
         RETURNING ${BILL_COLUMNS}`,
        [name, category || null, amount, frequency, startDate, dueDate, id],
      );
      return updated.rows[0];
    });

    if (!bill) return notFound();
    return Response.json({ success: true, bill });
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
