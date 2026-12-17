// Payment rules for a single billing period. Money is handled in integer
// paise (cents) so sums never pick up floating-point error.

import { formatINR } from "./money";

export type PeriodStatus = "unpaid" | "partial" | "paid";

export type PaymentDecision =
  | { ok: true; status: "paid" | "partial"; remainingCents: number }
  | { ok: false; error: string };

export const toCents = (amount: number | string) => Math.round(Number(amount) * 100);

export const formatRupees = (cents: number) => formatINR(cents / 100);

export function periodStatus(paidCents: number, amountCents: number): PeriodStatus {
  if (paidCents <= 0) return "unpaid";
  return paidCents >= amountCents ? "paid" : "partial";
}

/** Whether a payment may be recorded against a period, and the period's
 *  status afterwards. Overpaying the period is rejected. */
export function evaluatePayment(
  billAmountCents: number,
  alreadyPaidCents: number,
  paymentCents: number,
): PaymentDecision {
  const remaining = billAmountCents - alreadyPaidCents;
  if (paymentCents > remaining) {
    return {
      ok: false,
      error: `Payment exceeds the ${formatRupees(remaining)} remaining for this period`,
    };
  }
  const remainingCents = remaining - paymentCents;
  return { ok: true, status: remainingCents === 0 ? "paid" : "partial", remainingCents };
}
