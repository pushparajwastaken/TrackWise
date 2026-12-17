// Relative .ts import so `node --test` can load this module without the @/ alias.
import type { EntryCategory, ExpenseCategory, IncomeCategory } from "./categories.ts";
import type { EntryType } from "./entryType.ts";

/**
 * Keyword rules for suggesting a category from free text (an expense
 * description, or a merchant parsed from a bank SMS). Keywords are already
 * normalised (lowercase a–z/0–9 words separated by single spaces) and match
 * whole words only, so "bus" never matches "business", "rent" never matches
 * "current"/"parent"/"rental", and "jio" never matches "jiomart".
 * "Other" is deliberately absent: when unsure we suggest nothing.
 */
export const SUGGESTION_RULES: Readonly<
  Record<Exclude<ExpenseCategory, "Other">, readonly string[]>
> = {
  Food: [
    "swiggy", "zomato", "eatsure", "dominos", "pizza", "pizza hut", "mcdonalds",
    "kfc", "burger king", "starbucks", "chaayos", "haldirams", "cafe", "coffee",
    "restaurant", "restaurants", "dining", "lunch", "dinner", "breakfast", "food",
  ],
  Groceries: [
    "blinkit", "zepto", "bigbasket", "big basket", "instamart", "swiggy instamart",
    "dmart", "jiomart", "reliance fresh", "supermarket", "grocery", "groceries",
    "kirana", "vegetables", "fruits",
  ],
  Transport: [
    "uber", "ola", "ola cabs", "rapido", "metro", "cab", "taxi", "auto rickshaw",
    "petrol", "diesel", "fuel", "fastag", "fastag recharge", "toll", "parking", "bus",
  ],
  Travel: [
    "irctc", "makemytrip", "goibibo", "cleartrip", "yatra", "redbus", "ixigo",
    "indigo", "air india", "vistara", "spicejet", "akasa", "flight", "flights",
    "hotel", "oyo", "airbnb",
  ],
  "Bills & Utilities": [
    "airtel", "jio", "bsnl", "vodafone", "bescom", "msedcl", "tata power",
    "adani electricity", "electricity", "electricity bill", "water bill", "gas bill",
    "indane", "bharat gas", "broadband", "wifi", "act fibernet", "recharge",
    "mobile recharge", "postpaid", "prepaid", "dth", "tata play",
  ],
  Housing: ["rent", "house rent", "landlord", "nobroker", "society maintenance"],
  Shopping: [
    "amazon", "flipkart", "myntra", "ajio", "meesho", "nykaa", "tata cliq", "croma",
    "reliance digital", "decathlon", "ikea", "shopping",
  ],
  Entertainment: [
    "netflix", "spotify", "hotstar", "disney hotstar", "jiocinema", "prime video",
    "amazon prime", "bookmyshow", "pvr", "inox", "movie", "movies", "cinema", "zee5",
    "sonyliv", "youtube premium",
  ],
  Health: [
    "apollo", "apollo pharmacy", "pharmeasy", "1mg", "tata 1mg", "netmeds", "medplus",
    "practo", "pharmacy", "chemist", "hospital", "clinic", "doctor", "medicine",
    "medicines", "dentist", "diagnostics", "lab test",
  ],
  Education: [
    "udemy", "coursera", "unacademy", "byjus", "upgrad", "school fees", "college fees",
    "tuition", "course",
  ],
};

/** Same matching for money received. "Transfer in" has no reliable keyword, so it is never suggested. */
const INCOME_SUGGESTION_RULES: Readonly<
  Record<Exclude<IncomeCategory, "Other" | "Transfer in">, readonly string[]>
> = {
  Salary: ["salary", "payroll", "stipend", "wages"],
  Refund: ["refund", "refunded", "reversal", "cashback", "reimbursement"],
  Interest: ["interest"],
};

/**
 * Removed before matching: payment apps say nothing about what was bought
 * ("Amazon Pay electricity bill" is a bill, not shopping), and "ola electric"
 * sells scooters, not cab rides.
 */
const NEUTRAL_PHRASES = [
  "amazon pay", "google pay", "gpay", "phonepe", "paytm", "bhim", "upi", "ola electric",
] as const;

/** ' ` and U+2019 / U+02BC, built from code points so the source stays ASCII. */
const APOSTROPHES = new RegExp(
  `['\`${String.fromCodePoint(0x2019)}${String.fromCodePoint(0x02bc)}]`,
  "g",
);

/** Inputs are descriptions/merchants; anything past this is ignored (bounds the work). */
const MAX_INPUT_LENGTH = 500;

type Rule<C> = { needle: string; words: number; category: C };

function compileRules<C extends EntryCategory>(
  table: Readonly<Partial<Record<C, readonly string[]>>>,
): readonly Rule<C>[] {
  return Object.entries<readonly string[] | undefined>(table).flatMap(([category, keywords]) =>
    (keywords ?? []).map((keyword) => ({
      needle: ` ${keyword} `,
      words: keyword.split(" ").length,
      category: category as C,
    })),
  );
}

const RULES = compileRules<ExpenseCategory>(SUGGESTION_RULES);
const INCOME_RULES = compileRules<IncomeCategory>(INCOME_SUGGESTION_RULES);

/** "UPI/123/SWIGGY*Instamart", "Café", "Domino's" → " upi 123 swiggy instamart ", " cafe ", " dominos " */
function normalise(text: string): string {
  const words = text
    .slice(0, MAX_INPUT_LENGTH)
    // Lowercase first: "İ" lowercases to i + combining dot, which NFKD + \p{M} then drop.
    .toLowerCase()
    .normalize("NFKD")
    // Combining marks (é → e) and invisible format chars (zero-width space) join the word.
    .replace(/[\p{M}\p{Cf}]/gu, "")
    // Apostrophes join too: Domino's / Domino’s / Dominoʼs → dominos.
    .replace(APOSTROPHES, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  let padded = ` ${words} `;
  for (const phrase of NEUTRAL_PHRASES) {
    const needle = ` ${phrase} `;
    while (padded.includes(needle)) padded = padded.replace(needle, " ");
  }
  return padded;
}

/**
 * Suggests a canonical expense category for a description or merchant name,
 * or null when unsure. The longest matching phrase wins ("swiggy instamart" →
 * Groceries over "swiggy" → Food); if different categories tie for the longest
 * match, or nothing matches, it returns null. Never returns "Other".
 */
export function suggestCategory(text: string | null | undefined): ExpenseCategory | null {
  return bestMatch(text, RULES);
}

/** suggestCategory for either entry type; income text is matched against income rules only. */
export function suggestCategoryFor(
  type: EntryType,
  text: string | null | undefined,
): EntryCategory | null {
  return type === "income" ? bestMatch(text, INCOME_RULES) : bestMatch(text, RULES);
}

function bestMatch<C extends EntryCategory>(
  text: string | null | undefined,
  rules: readonly Rule<C>[],
): C | null {
  if (typeof text !== "string") return null;
  const haystack = normalise(text);
  if (haystack.trim() === "") return null;

  let best: C | null = null;
  let bestWords = 0;
  let tied = false;
  for (const rule of rules) {
    if (!haystack.includes(rule.needle)) continue;
    if (rule.words > bestWords) {
      best = rule.category;
      bestWords = rule.words;
      tied = false;
    } else if (rule.words === bestWords && rule.category !== best) {
      tied = true;
    }
  }
  return tied ? null : best;
}
