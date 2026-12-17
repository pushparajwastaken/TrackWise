import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { todayISO } from "@/lib/savings";
import {
  createGoal,
  errorResponse,
  listGoals,
  readJson,
  validationErrorResponse,
} from "@/lib/savingsGoals";
import { createGoalSchema } from "@/schema/savingsSchema";

export async function GET() {
  try {
    const user = await getSession();
    const goals = await listGoals(pool, user.id, todayISO());
    return Response.json({ success: true, goals });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getSession();
    const today = todayISO();
    const result = createGoalSchema(today).safeParse(await readJson(req));
    if (!result.success) return validationErrorResponse(result.error);

    const goal = await createGoal(pool, user.id, result.data, today);
    return Response.json({ success: true, goal }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
