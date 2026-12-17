import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { isUuid, todayISO } from "@/lib/savings";
import {
  deleteGoal,
  errorResponse,
  notFoundResponse,
  readJson,
  updateGoal,
  validationErrorResponse,
} from "@/lib/savingsGoals";
import { updateGoalSchema } from "@/schema/savingsSchema";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!isUuid(id)) return notFoundResponse();

    const result = updateGoalSchema.safeParse(await readJson(req));
    if (!result.success) return validationErrorResponse(result.error);

    const updated = await updateGoal(pool, user.id, id, result.data, todayISO());
    if (!updated.ok) {
      if (updated.reason === "deadline_in_past") {
        return Response.json(
          { success: false, error: "Deadline cannot be in the past" },
          { status: 400 },
        );
      }
      return notFoundResponse();
    }
    return Response.json({ success: true, goal: updated.goal });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!isUuid(id)) return notFoundResponse();

    const deleted = await deleteGoal(pool, user.id, id);
    if (!deleted) return notFoundResponse();
    return Response.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
