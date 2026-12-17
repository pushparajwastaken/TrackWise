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
import { createGoalSchema, idempotencyKeySchema } from "@/schema/savingsSchema";

const UNIQUE_VIOLATION = "23505";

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

    const key = idempotencyKeySchema.safeParse(
      req.headers.get("idempotency-key") ?? undefined,
    );
    if (!key.success) return validationErrorResponse(key.error);

    try {
      const goal = await createGoal(pool, user.id, result.data, today, key.data);
      return Response.json({ success: true, goal }, { status: 201 });
    } catch (error) {
      if (!key.data || (error as { code?: string }).code !== UNIQUE_VIOLATION) throw error;
      // The key was used before: return the caller's saved goal, or a conflict
      // that says nothing about whose row it is.
      const id = key.data.toLowerCase();
      const goal = (await listGoals(pool, user.id, today)).find((g) => g.id === id);
      return goal
        ? Response.json({ success: true, goal, replayed: true })
        : Response.json({ success: false, error: "Idempotency key conflict" }, { status: 409 });
    }
  } catch (error) {
    return errorResponse(error);
  }
}
