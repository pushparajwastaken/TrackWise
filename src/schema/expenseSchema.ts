import { z } from "zod";
// Relative .ts imports so `node --test` can load this module without the @/ alias.
import { amountSchema } from "../lib/money.ts";
import { ymdSchema } from "../lib/localDate.ts";
import { categoriesFor, normalizeCategoryFor } from "../lib/categories.ts";
import type { EntryType } from "../lib/entryType.ts";

// Accepts any casing/spacing of a category (or alias) valid for the entry type
// and stores the canonical name; rejects missing, empty and unknown categories.
const categoryField = (type: EntryType) =>
  z
    .string({ error: "Category is required" })
    .trim()
    .max(50, "Category is too long")
    .transform((value, ctx) => {
      if (value === "") {
        ctx.addIssue({ code: "custom", message: "Category is required" });
        return z.NEVER;
      }
      const category = normalizeCategoryFor(type, value);
      if (!category) {
        ctx.addIssue({
          code: "custom",
          message: `Unknown category. Use one of: ${categoriesFor(type).join(", ")}`,
        });
        return z.NEVER;
      }
      return category;
    });

const entryFields = <T extends EntryType>(type: T) =>
  z.object({
    type: z.literal(type),
    // Output: the canonical category name (see src/lib/categories.ts).
    category: categoryField(type),
    // Output: exact decimal string ("12.50") for the NUMERIC column. Always
    // positive; the type says which way the money moved.
    amount: amountSchema,
    description: z.string().max(500).optional(),
    // Output: a real calendar date as YYYY-MM-DD.
    expenseDate: ymdSchema,
  });

const entrySchema = z.discriminatedUnion(
  "type",
  [entryFields("expense"), entryFields("income")],
  {
    error: (issue) =>
      issue.code === "invalid_union" ? "Type must be expense or income" : undefined,
  },
);

/** True when the body says which type the entry is (even if the value is invalid). */
export function hasEntryType(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    "type" in body &&
    body.type !== undefined
  );
}

/** Adds the fallback type to a JSON object that has none; anything else is left for zod to reject. */
function withFallbackType(body: unknown, fallback: EntryType): unknown {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return body;
  return hasEntryType(body) ? body : { ...body, type: fallback };
}

/** A new entry. Clients that predate income send no type and mean an expense. */
export const expenseSchema = z.preprocess(
  (body) => withFallbackType(body, "expense"),
  entrySchema,
);

/**
 * Validates an update. A body without a type keeps the row's stored type, so a
 * stale tab can never turn income into spending by leaving it out.
 */
export function parseEntry(body: unknown, storedType: EntryType) {
  return entrySchema.parse(withFallbackType(body, storedType));
}
