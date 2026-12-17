import { z } from "zod";
import { getSession } from "../../../lib/checkSession";
import { pool } from "@/lib/db";
import { readJsonBody, toErrorResponse } from "@/lib/apiError";
import { expenseSchema } from "@/schema/expenseSchema";
import { EXPENSE_COLUMNS } from "@/lib/expenseColumns";

// v4 only: random keys cannot be predicted and pre-claimed by another user.
const idempotencyKeySchema = z
  .uuidv4("Idempotency-Key must be a UUID v4")
  .optional();

export async function GET() {
  try {
    const user = await getSession();

    const expenses = await pool.query(
      `
      SELECT ${EXPENSE_COLUMNS}
      FROM expenses
      WHERE user_id = $1
      ORDER BY expenses.expense_date DESC
      `,
      [user.id],
    );

    return Response.json({
      success: true,
      expenses: expenses.rows,
    });
  } catch (error) {
    return toErrorResponse(error, "GET /api/expenses");
  }
}

/**
 * Creates an expense, or an income entry when the body says type "income".
 * An optional `Idempotency-Key` header (client-generated UUID)
 * becomes the row id, so a retried or double-submitted request inserts once:
 * 201 on first insert, 200 with the caller's existing row on replay (the replayed
 * body is not compared; the client issues a fresh key when the form changes),
 * 409 when the key is taken but no row of the caller's matches (e.g. another
 * user's row) — without revealing anything about that row.
 */
export async function POST(req: Request) {
  try {
    const user = await getSession();
    const idempotencyKey = idempotencyKeySchema.parse(
      req.headers.get("idempotency-key") ?? undefined,
    );
    const body = await readJsonBody(req);
    const { type, amount, category, description, expenseDate } =
      expenseSchema.parse(body);
    const id = idempotencyKey ?? crypto.randomUUID();

    const inserted = await pool.query(
      `
      INSERT INTO expenses (id, user_id, category, amount, description, expense_date, type)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (id) DO NOTHING
      RETURNING ${EXPENSE_COLUMNS}
      `,
      [id, user.id, category, amount, description, expenseDate, type],
    );

    if (inserted.rows.length > 0) {
      return Response.json(
        {
          success: true,
          message: "Expense added successfully",
          expense: inserted.rows[0],
        },
        { status: 201 },
      );
    }

    const existing = await pool.query(
      `SELECT ${EXPENSE_COLUMNS} FROM expenses WHERE id = $1 AND user_id = $2`,
      [id, user.id],
    );
    if (existing.rows.length > 0) {
      return Response.json({
        success: true,
        message: "Expense already added",
        expense: existing.rows[0],
      });
    }
    return Response.json(
      { success: false, error: "Idempotency key conflict" },
      { status: 409 },
    );
  } catch (error) {
    return toErrorResponse(error, "POST /api/expenses");
  }
}
