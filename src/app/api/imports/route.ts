import { createHash } from "node:crypto";
import { z } from "zod";
import { getSession } from "@/lib/checkSession";
import { pool } from "@/lib/db";
import { readJsonBody, toErrorResponse } from "@/lib/apiError";
import { TODAY } from "@/lib/appDateSql";
import { suggestCategoryFor } from "@/lib/categorySuggest";
import { APP_TIME_ZONE } from "@/lib/localDate";
import { MAX_SMS_MESSAGES } from "@/lib/smsImport";
import { parseBankSms } from "@/lib/smsParser";

// Longer than any SMS; the parser rejects what is too long message by message.
const importSchema = z.object({
  messages: z.array(z.string().max(20_000)).min(1).max(MAX_SMS_MESSAGES),
});

const sourceHash = (message: string) =>
  createHash("sha256").update(message.replace(/\s+/g, " ").trim().toLowerCase()).digest("hex");

/**
 * Messages waiting for review, newest transaction first. `similar` is an existing
 * transaction of the same type and amount within a day: a warning, not a block.
 */
export async function GET() {
  try {
    const user = await getSession();
    const pending = await pool.query(
      `SELECT c.id, c.type, c.amount::text AS amount, c.merchant, c.account_last4, c.raw_text,
              to_char(c.expense_date, 'YYYY-MM-DD') AS expense_date, s.similar
       FROM import_candidates c
       LEFT JOIN LATERAL (
         SELECT json_build_object(
           'description', e.description,
           'category', e.category,
           'expense_date', to_char(e.expense_date, 'YYYY-MM-DD')
         ) AS similar
         FROM expenses e
         WHERE e.user_id = c.user_id AND e.type = c.type AND e.amount = c.amount
         AND e.expense_date BETWEEN COALESCE(c.expense_date, ${TODAY}) - 1
                                AND COALESCE(c.expense_date, ${TODAY}) + 1
         LIMIT 1
       ) s ON true
       WHERE c.user_id = $1 AND c.status = 'pending'
       ORDER BY c.expense_date DESC NULLS FIRST, c.created_at DESC, c.id`,
      [user.id, APP_TIME_ZONE],
    );
    return Response.json({
      success: true,
      pending: pending.rows.map((row) => ({
        ...row,
        // For income the wording ("salary", "refund") says more than the sender.
        category:
          suggestCategoryFor(row.type, row.merchant) ??
          (row.type === "income" ? suggestCategoryFor("income", row.raw_text) : null),
      })),
    });
  } catch (error) {
    return toErrorResponse(error, "GET /api/imports");
  }
}

/**
 * Reads pasted messages and holds the transactions for review. Answers with one
 * result per message, in order. Repeating a request adds nothing new.
 */
export async function POST(req: Request) {
  try {
    const user = await getSession();
    const { messages } = importSchema.parse(await readJsonBody(req));
    const results = [];
    for (const message of messages) {
      const parsed = parseBankSms(message);
      if (!parsed.ok) {
        results.push({ status: "rejected", reason: parsed.reason });
        continue;
      }
      const { direction, amount, merchant, date, accountLast4, reference } = parsed.candidate;
      // Conflicts on either the message itself or its bank reference.
      const inserted = await pool.query(
        `INSERT INTO import_candidates
           (id, user_id, source_hash, raw_text, type, amount, merchant, expense_date, account_last4, reference)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT DO NOTHING`,
        [
          crypto.randomUUID(),
          user.id,
          sourceHash(message),
          message.trim(),
          direction === "debit" ? "expense" : "income",
          amount,
          merchant,
          date,
          accountLast4,
          reference?.toUpperCase() ?? null,
        ],
      );
      results.push({ status: inserted.rowCount ? "added" : "duplicate" });
    }
    return Response.json({ success: true, results });
  } catch (error) {
    return toErrorResponse(error, "POST /api/imports");
  }
}
