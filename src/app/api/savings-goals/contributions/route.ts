import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { errorResponse, listHistory } from "@/lib/savingsGoals";

// Savings History: the signed-in user's contributions across all goals, newest first.
export async function GET() {
  try {
    const user = await getSession();
    return Response.json({
      success: true,
      contributions: await listHistory(pool, user.id),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
