import { z } from "zod";
import { getSession } from "@/lib/checkSession";
import { pool, withTransaction } from "@/lib/db";
import { dayAfter, nextDueDate, today, type BillFrequency } from "@/lib/billSchedule";
import { evaluatePayment, toCents } from "@/lib/billPayments";
import { PAYMENT_COLUMNS, errorResponse, notFound } from "@/lib/billsServer";
import { billPaymentSchema } from "@/schema/billPaymentSchema";

type Params = { params: Promise<{ id: string }> };

const UNIQUE_VIOLATION = "23505";

// Payment history for a bill, newest first. Works for archived bills too,
// so history stays visible after a bill is archived.
export async function GET(_req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return notFound();

    const bill = await pool.query(
      "SELECT id FROM recurring_bills WHERE id = $1 AND user_id = $2",
      [id, user.id],
    );
    if (bill.rows.length === 0) return notFound();

    const payments = await pool.query(
      `SELECT ${PAYMENT_COLUMNS} FROM bill_payments
       WHERE bill_id = $1
       ORDER BY paid_on DESC, created_at DESC`,
      [id],
    );
    return Response.json({ success: true, payments: payments.rows });
  } catch (error) {
    return errorResponse(error);
  }
}

type Outcome =
  | { kind: "notFound" }
  | { kind: "invalid"; error: string }
  | { kind: "keyConflict" }
  | { kind: "replayed"; payment: unknown }
  | { kind: "created"; payment: unknown; nextDueDate: string };

// Records a payment against the bill's current period (its next_due_date).
// Everything runs in one transaction holding a row lock on the bill, so
// concurrent payments for the same bill are serialised and a failure leaves
// neither a payment row nor a moved due date behind.
export async function POST(req: Request, { params }: Params) {
  try {
    const user = await getSession();
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return notFound();

    const parsed = billPaymentSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return Response.json(
        { success: false, errors: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const { amount, paidOn, note, idempotencyKey } = parsed.data;
    if (paidOn > today()) {
      return Response.json(
        { success: false, error: "Payment date cannot be in the future" },
        { status: 400 },
      );
    }

    const outcome = await withTransaction<Outcome>(async (client) => {
      const billResult = await client.query(
        `SELECT amount, frequency, start_date::text AS start_date,
                next_due_date::text AS next_due_date
         FROM recurring_bills
         WHERE id = $1 AND user_id = $2 AND is_active
         FOR UPDATE`,
        [id, user.id],
      );
      if (billResult.rows.length === 0) return { kind: "notFound" };
      const bill = billResult.rows[0] as {
        amount: string;
        frequency: BillFrequency;
        start_date: string;
        next_due_date: string;
      };

      // Retried request: return the payment already recorded under this key.
      // Checked after taking the lock, so a concurrent duplicate sees the
      // first request's committed row instead of inserting a second one.
      const prior = await client.query(
        `SELECT ${PAYMENT_COLUMNS} FROM bill_payments
         WHERE user_id = $1 AND idempotency_key = $2`,
        [user.id, idempotencyKey],
      );
      if (prior.rows.length > 0) {
        return prior.rows[0].bill_id === id
          ? { kind: "replayed", payment: prior.rows[0] }
          : { kind: "keyConflict" };
      }

      const billCents = toCents(bill.amount);
      const paidSoFar = async (period: string) =>
        toCents(
          (
            await client.query(
              `SELECT COALESCE(SUM(amount), 0) AS paid FROM bill_payments
               WHERE bill_id = $1 AND period_due_date = $2`,
              [id, period],
            )
          ).rows[0].paid,
        );
      const followingDueDate = (period: string) =>
        nextDueDate(bill.start_date, bill.frequency, dayAfter(period));

      let period = bill.next_due_date;
      let alreadyPaid = await paidSoFar(period);
      // The bill amount was lowered after partial payments covered it:
      // that period is settled, so move on before applying this payment.
      if (alreadyPaid >= billCents) {
        period = followingDueDate(period);
        alreadyPaid = await paidSoFar(period);
        await client.query(
          "UPDATE recurring_bills SET next_due_date = $1, updated_at = now() WHERE id = $2",
          [period, id],
        );
      }

      const decision = evaluatePayment(billCents, alreadyPaid, toCents(amount));
      if (!decision.ok) return { kind: "invalid", error: decision.error };

      const payment = await client.query(
        `INSERT INTO bill_payments
           (id, bill_id, user_id, amount, paid_on, period_due_date, status, note, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING ${PAYMENT_COLUMNS}`,
        [
          crypto.randomUUID(),
          id,
          user.id,
          amount,
          paidOn,
          period,
          decision.status,
          note || null,
          idempotencyKey,
        ],
      );

      let nextDue = period;
      if (decision.status === "paid") {
        nextDue = followingDueDate(period);
        await client.query(
          "UPDATE recurring_bills SET next_due_date = $1, updated_at = now() WHERE id = $2",
          [nextDue, id],
        );
      }
      return { kind: "created", payment: payment.rows[0], nextDueDate: nextDue };
    });

    switch (outcome.kind) {
      case "notFound":
        return notFound();
      case "invalid":
        return Response.json({ success: false, error: outcome.error }, { status: 400 });
      case "keyConflict":
        return Response.json(
          { success: false, error: "This idempotency key was already used for another bill" },
          { status: 409 },
        );
      case "replayed":
        return Response.json({ success: true, replayed: true, payment: outcome.payment });
      case "created":
        return Response.json(
          {
            success: true,
            payment: outcome.payment,
            bill: { id, next_due_date: outcome.nextDueDate },
          },
          { status: 201 },
        );
    }
  } catch (error) {
    // Backstop for the unique (user_id, idempotency_key) constraint; the
    // transaction has already been rolled back.
    if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
      return Response.json(
        { success: false, error: "Duplicate payment request" },
        { status: 409 },
      );
    }
    return errorResponse(error);
  }
}
