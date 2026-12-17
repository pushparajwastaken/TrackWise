import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { readJsonBody, toErrorResponse } from "@/lib/apiError";
import { MONTH_START, NEXT_MONTH_START } from "@/lib/appDateSql";
import { APP_TIME_ZONE } from "@/lib/localDate";
import { categoryBudgetSchema } from "@/schema/budgetSchema";

/** Every category budget with this month's spending in it, fullest first. */
export async function GET() {
  try {
    const user = await getSession();
    const budgets = await pool.query(
      `SELECT category, amount::text AS amount, round(spent::numeric, 2)::text AS spent
       FROM (
         SELECT b.category, b.amount, COALESCE((
           SELECT SUM(amount) FROM expenses
           WHERE user_id = b.user_id
           AND category = b.category
           AND type = 'expense'
           AND expense_date >= ${MONTH_START}
           AND expense_date < ${NEXT_MONTH_START}
         ), 0) AS spent
         FROM category_budgets b WHERE b.user_id = $1
       ) totals
       ORDER BY totals.spent / totals.amount DESC, category`,
      [user.id, APP_TIME_ZONE],
    );
    return Response.json({ success: true, budgets: budgets.rows });
  } catch (error) {
    return toErrorResponse(error, "GET /api/category-budgets");
  }
}

/** Sets a category's monthly limit, replacing any it already has. */
export async function PUT(req: Request) {
  try {
    const user = await getSession();
    const { category, amount } = categoryBudgetSchema.parse(await readJsonBody(req));
    await pool.query(
      `INSERT INTO category_budgets (user_id, category, amount)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, category)
       DO UPDATE SET amount = EXCLUDED.amount, updated_at = now()`,
      [user.id, category, amount],
    );
    return Response.json({ success: true });
  } catch (error) {
    return toErrorResponse(error, "PUT /api/category-budgets");
  }
}

/** Removes the limit for ?category=. Succeeds if there was none, so a retry is harmless. */
export async function DELETE(req: Request) {
  try {
    const user = await getSession();
    const category = categoryBudgetSchema.shape.category.parse(
      new URL(req.url).searchParams.get("category"),
    );
    await pool.query("DELETE FROM category_budgets WHERE user_id = $1 AND category = $2", [
      user.id,
      category,
    ]);
    return Response.json({ success: true });
  } catch (error) {
    return toErrorResponse(error, "DELETE /api/category-budgets");
  }
}
