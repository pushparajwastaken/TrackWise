import { z } from "zod";
import type { EntryType } from "./entryType.ts";

/** Largest single expense or monthly budget accepted, in rupees (₹1 crore). */
export const MAX_AMOUNT = 10_000_000;
const MAX_AMOUNT_PAISE = MAX_AMOUNT * 100;

// Values are at most ~1e9 paise, where a double's spacing is ~1e-7, so any
// representation noise (0.1 + 0.2 → 30.000000000000004 paise) is far below this
// while a real third decimal (1.005 → 100.4999…) is far above it.
const PAISE_EPSILON = 1e-6;

/**
 * Converts rupees to whole paise, or null when the value is not finite or has
 * more than 2 decimal places. Float noise from client-side arithmetic is absorbed.
 */
export function toPaise(rupees: number): number | null {
  if (!Number.isFinite(rupees)) return null;
  const scaled = rupees * 100;
  const paise = Math.round(scaled);
  if (!Number.isSafeInteger(paise)) return null;
  return Math.abs(scaled - paise) <= PAISE_EPSILON ? paise : null;
}

/** Exact decimal string for Postgres NUMERIC, e.g. 1250 → "12.50". No float maths. */
export function paiseToDecimalString(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `${rupees}.${String(rest).padStart(2, "0")}`;
}

/**
 * Reads a non-negative decimal string as Postgres returns NUMERIC ("12.50")
 * into exact integer paise, without float maths. Null for anything else.
 */
export function decimalTextToPaise(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? paise : null;
}

/**
 * A positive rupee amount with at most 2 decimals, up to MAX_AMOUNT.
 * Outputs the exact decimal string to store, e.g. 0.1 + 0.2 → "0.30".
 */
export const rupeeAmountSchema = (label: string) =>
  z
    .number(`${label} must be a number`)
    .positive(`${label} must be greater than 0`)
    .max(MAX_AMOUNT, `${label} is too large`)
    .transform((rupees, ctx) => {
      const paise = toPaise(rupees);
      if (paise === null || paise <= 0) {
        ctx.addIssue({
          code: "custom",
          message:
            Math.round(rupees * 100) <= 0
              ? `${label} must be at least ₹0.01`
              : `${label} can have at most 2 decimal places`,
        });
        return z.NEVER;
      }
      return paiseToDecimalString(paise);
    });

export const amountSchema = rupeeAmountSchema("Amount");

/**
 * Parses what a user typed ("12.5") into rupees, or null if it is not a plain
 * positive number with at most 2 decimals within MAX_AMOUNT. Digits are read
 * as integers, so no rounding happens.
 */
export function parseAmountInput(input: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const paise =
    Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(paise) || paise <= 0 || paise > MAX_AMOUNT_PAISE) {
    return null;
  }
  return paise / 100;
}

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Displays rupees as "₹1,23,456.50". Accepts NUMERIC strings from Postgres. */
export function formatINR(value: number | string): string {
  const rupees = typeof value === "number" ? value : Number(value);
  return Number.isFinite(rupees) ? inr.format(rupees) : "—";
}

/**
 * Displays an entry's amount with its direction: "−₹250.00" spent, "+₹5,000.00"
 * received. A legacy negative amount keeps its own minus instead of gaining a second.
 */
export function formatSignedINR(value: number | string, type: EntryType): string {
  const rupees = Number(value);
  const text = formatINR(value);
  if (!Number.isFinite(rupees) || rupees < 0) return text;
  return `${type === "income" ? "+" : "−"}${text}`;
}

/** Shown when parseAmountInput rejects what the user typed. */
export const AMOUNT_INPUT_HINT = `Enter an amount between ₹0.01 and ${formatINR(MAX_AMOUNT)} with at most 2 decimals`;
