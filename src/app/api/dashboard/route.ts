import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { toErrorResponse } from "@/lib/apiError";
import { EXPENSE_COLUMNS } from "@/lib/expenseColumns";
import { APP_TIME_ZONE } from "@/lib/localDate";
import { mergeCategoryTotals } from "@/lib/categories";

// "Today" in the app zone ($2 = APP_TIME_ZONE), independent of the DB server zone.
const TODAY = `(now() AT TIME ZONE $2::text)::date`;
// ::timestamp keeps date_trunc off timestamptz, so the DB session zone never matters.
const MONTH_START = `date_trunc('month', ${TODAY}::timestamp)::date`;

export async function GET() {
  try {
    const user = await getSession();
    const [weeklyComparisons, categorySpent, budgetLeft, lastExpenses, daily] =
      await Promise.all([
        pool.query(
          `SELECT to_char(date_trunc('week', expense_date::timestamp), 'YYYY-MM-DD') AS week,
        round(SUM(amount)::numeric, 2)::text AS total
        FROM expenses
        WHERE user_id=$1
        AND type = 'expense'
        AND expense_date >= ${TODAY} - 28
        GROUP BY week
        ORDER BY week`,
          [user.id, APP_TIME_ZONE],
        ),
        pool.query(
          ` SELECT category, round(SUM(amount)::numeric, 2)::text AS total
        FROM expenses WHERE user_id=$1 AND type = 'expense'
        GROUP BY category ORDER BY SUM(amount) DESC, category`,
          [user.id],
        ),
        // Income is reported on its own and never changes spent or budget_left.
        pool.query(
          `  SELECT
      round(COALESCE(u.budget, 0)::numeric, 2)::text AS budget,
      round(COALESCE(SUM(e.amount) FILTER (WHERE e.type = 'expense'), 0)::numeric, 2)::text AS spent,
      round(COALESCE(SUM(e.amount) FILTER (WHERE e.type = 'income'), 0)::numeric, 2)::text AS received,
      round((COALESCE(u.budget, 0) - COALESCE(SUM(e.amount) FILTER (WHERE e.type = 'expense'), 0))::numeric, 2)::text AS budget_left
  FROM users u
  LEFT JOIN expenses e
      ON u.id = e.user_id
      AND e.expense_date >= ${MONTH_START}
      AND e.expense_date < (${MONTH_START} + interval '1 month')::date
  WHERE u.id = $1
  GROUP BY u.budget`,
          [user.id, APP_TIME_ZONE],
        ),
        pool.query(
          ` SELECT ${EXPENSE_COLUMNS} FROM expenses WHERE user_id=$1
        ORDER BY expenses.expense_date DESC
        LIMIT 5`,
          [user.id],
        ),
        // Half-open range: correct whether expense_date is DATE or TIMESTAMP.
        pool.query(
          ` SELECT round(u.daily_budget::numeric, 2)::text AS daily_budget,
        round(COALESCE((
          SELECT SUM(amount) FROM expenses
          WHERE user_id = u.id
          AND type = 'expense'
          AND expense_date >= ${TODAY}
          AND expense_date < ${TODAY} + 1
        ), 0)::numeric, 2)::text AS spent_today
        FROM users u WHERE u.id = $1`,
          [user.id, APP_TIME_ZONE],
        ),
      ]);
    // Sums are exact NUMERIC in SQL; Number() here is for display only.
    const totals = budgetLeft.rows[0];
    return Response.json({
      budget: Number(totals?.budget ?? 0),
      spent: Number(totals?.spent ?? 0),
      received: Number(totals?.received ?? 0),
      budgetLeft: Number(totals?.budget_left ?? 0),
      dailyBudget: Number(daily.rows[0]?.daily_budget ?? 0),
      spentToday: Number(daily.rows[0]?.spent_today ?? 0),
      weeklyComparisons: weeklyComparisons.rows,
      // Merge legacy variants ("food", " Food", unknown) into canonical categories
      // (exact paise); a no-op re-sort once the category migration is applied.
      categorySpent: mergeCategoryTotals(categorySpent.rows),
      lastExpenses: lastExpenses.rows,
    });
  } catch (error) {
    return toErrorResponse(error, "GET /api/dashboard");
  }
}
