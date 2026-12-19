import type { PoolClient } from "pg";
import { z } from "zod";
import { getSession } from "@/lib/checkSession";
import { withTransaction } from "@/lib/db";
import { readJsonBody, toErrorResponse } from "@/lib/apiError";
import { expenseSchema } from "@/schema/expenseSchema";

type Params = { params: Promise<{ id: string }> };
type Status = "pending" | "confirmed" | "ignored";

const fail = (status: number, error: string) =>
  Response.json({ success: false, error }, { status });
const notFound = () => fail(404, "Message not found");

/** Locks the message until the transaction ends, so two decisions cannot overlap. */
async function lockStatus(client: PoolClient, id: string, userId: string): Promise<Status | null> {
  const found = await client.query(
    "SELECT status FROM import_candidates WHERE id = $1 AND user_id = $2 FOR UPDATE",
    [id, userId],
  );
  return found.rows[0]?.status ?? null;
}

/** Records the decision and deletes the message text. */
const decide = (client: PoolClient, id: string, status: Status) =>
  client.query(
    "UPDATE import_candidates SET status = $2, raw_text = NULL, decided_at = now() WHERE id = $1",
    [id, status],
  );

/**
 * Confirms a message: the body is the transaction as the user corrected it, in the
 * same shape as POST /api/expenses. 201 when added, 200 when it already was.
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return notFound();
    const entry = expenseSchema.parse(await readJsonBody(req));

    const before = await withTransaction(async (client) => {
      const status = await lockStatus(client, id, user.id);
      if (status === "pending") {
        await client.query(
          `INSERT INTO expenses (id, user_id, category, amount, description, expense_date, type)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [id, user.id, entry.category, entry.amount, entry.description, entry.expenseDate, entry.type],
        );
        await decide(client, id, "confirmed");
      }
      return status;
    });

    if (before === null) return notFound();
    if (before === "ignored") return fail(409, "You already ignored this message");
    return Response.json({ success: true }, { status: before === "pending" ? 201 : 200 });
  } catch (error) {
    return toErrorResponse(error, "POST /api/imports/[id]");
  }
}

/** Ignores a message: nothing is added. Repeating it is harmless. */
export async function DELETE(_req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return notFound();

    const before = await withTransaction(async (client) => {
      const status = await lockStatus(client, id, user.id);
      if (status === "pending") await decide(client, id, "ignored");
      return status;
    });

    if (before === null) return notFound();
    if (before === "confirmed") return fail(409, "This message was already added as a transaction");
    return Response.json({ success: true });
  } catch (error) {
    return toErrorResponse(error, "DELETE /api/imports/[id]");
  }
}
