import { getSession } from "../../../lib/checkSession";
import { budgetSchema } from "@/schema/budgetSchema";
import { pool } from "@/lib/db";
import { readJsonBody, toErrorResponse } from "@/lib/apiError";
export async function POST(req: Request) {
  try {
    const user = await getSession();
    const body = await readJsonBody(req);
    const { budget, dailyBudget } = budgetSchema.parse(body);
    // NULL leaves the column unchanged, so either budget can be updated alone.
    await pool.query(
      `
        UPDATE users
        SET budget = COALESCE($1, budget),
            daily_budget = COALESCE($2, daily_budget)
        WHERE id = $3`,
      [budget ?? null, dailyBudget ?? null, user.id],
    );
    return Response.json({
      message: "Budget updated successfully",
    });
  } catch (error) {
    return toErrorResponse(error, "POST /api/budget");
  }
}
