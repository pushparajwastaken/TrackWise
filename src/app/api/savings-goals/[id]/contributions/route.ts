import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { isUuid, todayISO } from "@/lib/savings";
import {
  addContribution,
  errorResponse,
  listContributions,
  notFoundResponse,
  readJson,
  validationErrorResponse,
} from "@/lib/savingsGoals";
import { contributionSchema, idempotencyKeySchema } from "@/schema/savingsSchema";

type Params = { params: Promise<{ id: string }> };

// One goal's contributions; ../../contributions serves the history of all goals.
export async function GET(_req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!isUuid(id)) return notFoundResponse();

    const contributions = await listContributions(pool, user.id, id);
    if (!contributions) return notFoundResponse();
    return Response.json({ success: true, contributions });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!isUuid(id)) return notFoundResponse();

    const today = todayISO();
    const result = contributionSchema(today).safeParse(await readJson(req));
    if (!result.success) return validationErrorResponse(result.error);

    const key = idempotencyKeySchema.safeParse(
      req.headers.get("idempotency-key") ?? undefined,
    );
    if (!key.success) return validationErrorResponse(key.error);

    const added = await addContribution(pool, user.id, id, result.data, today, key.data);
    if (!added.ok) {
      if (added.reason === "not_found") return notFoundResponse();
      return Response.json(
        { success: false, error: "Idempotency key conflict" },
        { status: 409 },
      );
    }
    return Response.json(
      { success: true, contribution: added.contribution, replayed: added.replayed },
      { status: added.replayed ? 200 : 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
