import { z } from "zod";
import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { BILL_COLUMNS, errorResponse, notFound } from "@/lib/billsServer";

type Params = { params: Promise<{ id: string }> };

// Undoes an archive. The due date is left as it was, so a period missed while
// the bill was archived shows as overdue instead of being skipped silently.
export async function POST(_req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return notFound();

    const bill = await pool.query(
      `UPDATE recurring_bills SET is_active = TRUE, updated_at = now()
       WHERE id = $1 AND user_id = $2 AND NOT is_active
       RETURNING ${BILL_COLUMNS}`,
      [id, user.id],
    );

    if (bill.rows.length === 0) return notFound();
    return Response.json({ success: true, bill: bill.rows[0] });
  } catch (error) {
    return errorResponse(error);
  }
}
