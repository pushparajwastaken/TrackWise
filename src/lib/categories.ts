// Relative .ts import so `node --test` can load this module without the @/ alias.
import { decimalTextToPaise, paiseToDecimalString } from "./money.ts";
import type { EntryType } from "./entryType.ts";

// Canonical expense categories. This is the single source of truth used by
// validation, the UI and the dashboard summaries. Keep it in sync with
// db/migrations/20261211_expense_categories.up.sql (a test checks this).
export const EXPENSE_CATEGORIES = [
  "Food",
  "Groceries",
  "Transport",
  "Housing",
  "Bills & Utilities",
  "Shopping",
  "Entertainment",
  "Health",
  "Education",
  "Travel",
  "Other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

// Categories for money received. Keep in sync with
// db/migrations/20261212_expense_type.up.sql (a test checks this).
export const INCOME_CATEGORIES = ["Salary", "Refund", "Interest", "Transfer in", "Other"] as const;

export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];
export type EntryCategory = ExpenseCategory | IncomeCategory;

/** The categories a user can pick for an entry of this type. */
export function categoriesFor(type: EntryType): readonly EntryCategory[] {
  return type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

export const FALLBACK_CATEGORY: ExpenseCategory = "Other";

// Common free-text values that map onto a canonical category.
const ALIASES: Record<string, ExpenseCategory> = {
  dining: "Food",
  restaurant: "Food",
  restaurants: "Food",
  "eating out": "Food",
  grocery: "Groceries",
  transportation: "Transport",
  commute: "Transport",
  fuel: "Transport",
  petrol: "Transport",
  rent: "Housing",
  bills: "Bills & Utilities",
  bill: "Bills & Utilities",
  utilities: "Bills & Utilities",
  utility: "Bills & Utilities",
  "bills and utilities": "Bills & Utilities",
  clothing: "Shopping",
  clothes: "Shopping",
  movies: "Entertainment",
  medical: "Health",
  medicine: "Health",
  healthcare: "Health",
  books: "Education",
  vacation: "Travel",
  trip: "Travel",
  misc: "Other",
  miscellaneous: "Other",
};

function toKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Every lower-cased lookup key (canonical names and aliases) → canonical category. */
export const CATEGORY_LOOKUP: ReadonlyMap<string, ExpenseCategory> = new Map([
  ...EXPENSE_CATEGORIES.map((c) => [c.toLowerCase(), c] as const),
  ...Object.entries(ALIASES),
]);

/** Returns the canonical category for a raw value, or null if it is missing or unknown. */
export function normalizeCategory(raw: unknown): ExpenseCategory | null {
  if (typeof raw !== "string") return null;
  return CATEGORY_LOOKUP.get(toKey(raw)) ?? null;
}

/** The canonical category if it is valid for this entry type, else null. */
export function normalizeCategoryFor(type: EntryType, raw: unknown): EntryCategory | null {
  if (type === "expense") return normalizeCategory(raw);
  if (typeof raw !== "string") return null;
  const key = toKey(raw);
  return INCOME_CATEGORIES.find((category) => category.toLowerCase() === key) ?? null;
}

/** Like normalizeCategory, but legacy/unknown values fall back to "Other". */
export function toKnownCategory(raw: unknown): ExpenseCategory {
  return normalizeCategory(raw) ?? FALLBACK_CATEGORY;
}

export const CATEGORY_PLACEHOLDER = "Select a category";

/**
 * Placeholder for an edit form whose stored category is a legacy free-text
 * value (pre-migration): shows the old value so the user can re-pick it
 * instead of it being silently saved as "Other". Canonical/empty → default prompt.
 * Also covers a stored category that does not fit the type the user switched to.
 */
export function legacyCategoryPlaceholder(stored: unknown, type: EntryType = "expense"): string {
  if (typeof stored !== "string" || normalizeCategoryFor(type, stored)) return CATEGORY_PLACEHOLDER;
  const text = stored.trim().replace(/\s+/g, " ");
  if (!text) return CATEGORY_PLACEHOLDER;
  const shown = text.length > 40 ? `${text.slice(0, 40)}…` : text;
  return `Was “${shown}” — pick a category`;
}

/**
 * Merges per-category totals from the database so that legacy rows stored as
 * "food", " Food" or an unknown value are reported under one canonical
 * category. Totals are summed as exact integer paise (no float maths), stay
 * decimal strings like pg's NUMERIC text, and are sorted by total desc, then name.
 * Once the category migration is applied every row is canonical and this only re-sorts.
 */
export function mergeCategoryTotals(
  rows: { category: unknown; total: unknown }[],
): { category: ExpenseCategory; total: string }[] {
  const paise = new Map<ExpenseCategory, number>();
  for (const row of rows) {
    const amount = signedTextToPaise(row.total);
    if (amount === null) continue; // only non-decimal text (SQL never produces it)
    const category = toKnownCategory(row.category);
    const sum = (paise.get(category) ?? 0) + amount;
    if (!Number.isSafeInteger(sum)) {
      throw new RangeError(`Category total for ${category} exceeds safe integer paise`);
    }
    paise.set(category, sum);
  }
  return [...paise.entries()]
    // Plain code-unit comparison: tie order must not depend on the runtime locale.
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([category, total]) => ({
      category,
      total: (total < 0 ? "-" : "") + paiseToDecimalString(Math.abs(total)),
    }));
}

/** NUMERIC text with an optional leading "-" (legacy negative rows) → signed paise. */
function signedTextToPaise(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  const negative = trimmed.startsWith("-");
  const paise = decimalTextToPaise(negative ? trimmed.slice(1) : trimmed);
  return paise === null ? null : negative ? -paise : paise;
}
