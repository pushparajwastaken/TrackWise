import { z } from "zod";
import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { readJsonBody, toErrorResponse } from "@/lib/apiError";
import { hasEntryType, parseEntry } from "@/schema/expenseSchema";
import type { EntryType } from "@/lib/entryType";
import { EXPENSE_COLUMNS } from "@/lib/expenseColumns";
import { NextRequest } from "next/server";

const notFound = () =>
  Response.json(
    { success: false, error: "Expense not found" },
    { status: 404 },
  );

// Ids are UUIDs; anything else cannot match a row, so answer 404 instead of
// letting Postgres raise a cast error.
const isValidId = (id: string) => z.uuid().safeParse(id).success;

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    const { id: expenseId } = await params;
    if (!isValidId(expenseId)) return notFound();
    const request = await readJsonBody(req);
    // A client that predates income sends no type: keep the stored one, so it
    // can never turn income into spending. The UPDATE then only matches while the
    // row still has that type, so a concurrent type change is not reverted.
    let storedType: EntryType | null = null;
    if (!hasEntryType(request)) {
      const stored = await pool.query<{ type: EntryType }>(
        `SELECT type FROM expenses WHERE id=$1 AND user_id=$2`,
        [expenseId, user.id],
      );
      if (stored.rows.length === 0) return notFound();
      storedType = stored.rows[0].type;
    }
    const { type, amount, category, description, expenseDate } = parseEntry(
      request,
      storedType ?? "expense",
    );
    const updatedExpense = await pool.query(
      `
    UPDATE expenses SET
    amount=$1,
    category=$2,
    description=$3,
    expense_date=$4,
    type=$5
    WHERE id=$6 AND user_id=$7 AND type = COALESCE($8::text, type)
    RETURNING ${EXPENSE_COLUMNS}
    `,
      [amount, category, description, expenseDate, type, expenseId, user.id, storedType],
    );
    if (updatedExpense.rows.length === 0) {
      return notFound();
    }

    return Response.json({
      success: true,
      expense: updatedExpense.rows[0],
    });
  } catch (error) {
    return toErrorResponse(error, "PATCH /api/expenses/[id]");
  }
}
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    const { id: expenseId } = await params;
    if (!isValidId(expenseId)) return notFound();
    const deletedExpense = await pool.query(
      `
      DELETE FROM expenses
      WHERE id = $1
      AND user_id = $2
      RETURNING ${EXPENSE_COLUMNS}
      `,
      [expenseId, user.id],
    );

    if (deletedExpense.rows.length === 0) {
      return notFound();
    }

    return Response.json({
      success: true,
      deletedExpense: deletedExpense.rows[0],
    });
  } catch (error) {
    return toErrorResponse(error, "DELETE /api/expenses/[id]");
  }
}
