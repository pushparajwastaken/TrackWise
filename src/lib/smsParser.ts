/**
 * Pure, dependency-free parser that turns ONE pasted Indian bank SMS into a structured
 * candidate transaction, or a typed rejection reason.
 *
 * Behaviour is modelled on the ideas in Kharcha's mobile/src/lib/parser.ts (MIT) — contextual
 * amount first, OTP/promo rejection, account last digits, reference, discrete confidence tiers —
 * but every pattern here is written independently; no code or regex is copied from it.
 *
 * Differences from Kharcha:
 *  - direction is resolved after removing what happened to the COUNTERPARTY
 *    ("credited to VPA x", "; SHOP credited", "debited from VPA y"), so common UPI alerts that
 *    mention both words are no longer rejected;
 *  - the transaction date is extracted (YYYY-MM-DD, calendar-validated, day-first);
 *  - amounts are parsed from digits into integer paise plus a 2-dp string — no float math;
 *  - rejections carry a typed reason; reminders / balance-only alerts give `no_direction`;
 *  - "do not share" alone is not treated as an OTP; a code or validity window is required;
 *  - category suggestion is out of scope: `categoryHint` is always null (filled later by
 *    suggestCategory in a separate module).
 *
 * Regexes avoid lookbehind, named groups, the `s` flag and `\p{…}` because tsconfig targets ES2017.
 */

export type SmsDirection = "debit" | "credit";
export type SmsChannel = "upi" | "card" | "neft" | "imps" | "rtgs" | "atm";
export type SmsRejectReason =
  | "otp"
  | "promo"
  | "no_direction"
  | "no_amount"
  | "invalid_amount"
  | "too_long"
  | "empty";
export type SmsConfidence = 0.95 | 0.84 | 0.68 | 0.45;

export interface SmsTransactionCandidate {
  direction: SmsDirection;
  /** Exact amount in paise: a safe integer in 1..MAX_AMOUNT_PAISE, built from digits. */
  amountPaise: number;
  /** Same amount as a canonical 2-dp rupee string, e.g. "2480.00". */
  amount: string;
  /** Counterparty as printed (VPAs lowercased, ALL-CAPS names title-cased), or null. */
  merchant: string | null;
  /** Last 3-4 digits of the user's account/card as printed, or null. */
  accountLast4: string | null;
  /** UPI Ref / RRN / UTR / Refno / IMPS ref, or null. */
  reference: string | null;
  /** Transaction date as YYYY-MM-DD (day-first parsing), or null when absent/invalid. */
  date: string | null;
  channel: SmsChannel | null;
  /** True when the amount sat next to a transaction verb (not a bare currency amount). */
  amountIsContextual: boolean;
  confidence: SmsConfidence;
  /** Hook for category suggestion (separate module). Always null from this parser. */
  categoryHint: null;
}

export type SmsParseResult =
  | { ok: true; candidate: SmsTransactionCandidate }
  | { ok: false; reason: SmsRejectReason };

export const MAX_SMS_LENGTH = 4000;
/** ₹1 crore in paise. */
export const MAX_AMOUNT_PAISE = 1_000_000_000;

// ---------------------------------------------------------------------------
// Pattern building blocks
// ---------------------------------------------------------------------------

const CUR = String.raw`(?:\bRs\.?:?|\bINR:?|₹)`;
const NUM = String.raw`(\d+(?:,\d+)*(?:\.\d+)?)`;

const OTP_WORD = String.raw`(?:OTP|one[\s-]?time[\s-]?password|verification\s+code|login\s+code)`;
const OTP_PATTERNS: readonly RegExp[] = [
  // "OTP … is 123456" / "OTP: 123456" within one sentence (decimal points allowed, full stops not).
  new RegExp(String.raw`\b${OTP_WORD}\b(?:[^.]|\.\d){0,80}?(?:\bis|:)\s*\d{4,8}\b`, "i"),
  new RegExp(String.raw`\b\d{4,8}\s+is\s+(?:your\s+|the\s+)?${OTP_WORD}\b`, "i"),
  /\b(?:use|enter)\s+(?:(?:the\s+)?(?:code|OTP|PIN)\s+)?\d{4,8}\s+(?:to|for)\s+(?:authori[sz]e|verify|complete|confirm|log\s?in)\b/i,
  /\bvalid\s+(?:for|till|upto)\s+(?:the\s+next\s+)?\d+\s*min/i,
];

const PROMO_PATTERN =
  /\b(?:cashback\s+offer|apply\s+now|limited\s+(?:time|period)|shop\s+now|sale\s+ends|pre[\s-]?approved|click\s+here|congratulations)\b|\bT&C\s+apply\b/i;
/** Promo words that also occur in merchant names: they only reject when no transaction amount is present. */
const WEAK_PROMO_PATTERN = /\b(?:discount|coupon)\b/i;

/** Future-tense or due-date wording: nothing has moved yet. */
const REMINDER_PATTERN =
  /\bwill\s+be\s+(?:auto[\s-]?)?(?:debited|credited|deducted)\b|\b(?:is|are|falls)\s+due\b|\bdue\s+(?:on|by|date)\b|\bpayment\s+due\b|\bmin(?:imum)?\.?\s+(?:amt|amount)\s+due\b|\boverdue\b|\bplease\s+maintain\s+(?:sufficient\s+)?balance\b/i;

/** A whole clause promising money later. The bound keeps the search linear in practice. */
const PROMISED_CREDIT_PATTERN =
  /(?:[^.;]|\.\d){0,200}\bwill\s+be\s+(?:auto[\s-]?)?(?:credited|refunded|reversed)\b(?:[^.;]|\.\d)*/gi;

/**
 * "Dr."/"Cr." meaning debited/credited: after is/was/been, or before an amount or
 * an account. Otherwise it may be a doctor ("Dr. Sharma") or a crore ("Rs 1 Cr").
 */
const drCr = (letters: string) =>
  new RegExp(
    String.raw`\b(?:${letters})\b\.?(?=\s*(?:(?:from|to|by|with|for|in)\s+(?:(?:your|ur|a\/?c|acct|account|VPA)\b|${CUR}|[a-z0-9._-]+@)|${CUR}))`,
    "gi",
  );
const DR_PATTERN = drCr("Dr");
const CR_PATTERN = drCr("Cr");

/** Phrases describing the counterparty's side of the movement, removed before direction checks. */
const COUNTERPARTY_PATTERNS: readonly RegExp[] = [
  /\b(?:and\s+)?credited\s+to\s+(?:the\s+)?(?:VPA|beneficiary|payee)\b/gi,
  /\bcredited\s+to\s+[a-z0-9._-]+@[a-z0-9.-]+/gi,
  /;\s*[^;.]{1,60}?\s+credited\b/gi,
  /\band\s+credited\s+to\s+(?!(?:your|ur)\b|a\/?c\b|acct\b|account\b)/gi,
  /\bdebited\s+from\s+(?:VPA\b|[a-z0-9._-]+@|(?:the\s+)?(?:sender|remitter|payer)\b)/gi,
  /\bsent\s+by\b/gi,
  /\breward\s+points?\s+(?:\w+\s+)?credited\b/gi,
  /\bcredit\s+limit\b/gi,
];
const CARD_TYPE_PATTERN = /\b(?:credit|debit)\s+card\b/gi;

const DEBIT_WORDS = /\b(?:debit(?:ed)?|spent|paid|purchase|withdrawn|withdrawal|sent|deducted)\b/i;
const CREDIT_WORDS = /\b(?:credit(?:ed)?|received|refund(?:ed)?|deposited|reversed|reversal)\b/i;

const CONTEXTUAL_AMOUNT_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`\b(?:debited|credited)\s+(?:by|for|with)\s+(?:an?\s+amount\s+of\s+)?(?:${CUR}\s*)?${NUM}`, "i"),
  new RegExp(
    String.raw`\b(?:spent|paid|received|sent|withdrawn|deposited|(?:txn|transaction|purchase|refund|payment)\s+of)\s+(?:of\s+)?(?:${CUR}\s*)?${NUM}`,
    "i",
  ),
  new RegExp(
    String.raw`${CUR}\s*${NUM}\s*(?:\/-)?\s*(?:(?:has|have)\s+been\s+|was\s+|is\s+)?(?:debited|credited|spent|paid|received|sent|withdrawn|deposited|reversed|refunded)\b`,
    "i",
  ),
];
const ANY_AMOUNT_SOURCE = String.raw`${CUR}\s*${NUM}`;
const NON_TRANSACTION_AMOUNT_PREFIX =
  /(?:\bbal(?:ance)?|\bavl|\bavailable|\blimit|\boutstanding|\bdue)\b[^.]{0,20}$/i;

const ACCOUNT_PATTERN =
  /\b(?:A\/?c|Acct|Account|Card)\b\.?\s*(?:no\.?|number|ending(?:\s+with)?)?\s*[\dXx*.-]{0,20}?\s*(\d{3,4})\b/i;

const REFERENCE_SOURCE = String.raw`\b(?:UPI\s*)?(?:Ref(?:erence)?\.?\s*(?:No|Number)?\.?|RRN|UTR(?:\s*No\.?)?|UPI)\s*[:#.-]?\s*([A-Z0-9]{8,})`;
const RAIL_SEGMENT = String.raw`\b(?:IMPS|NEFT|RTGS|UPI)\/(?:[A-Z0-9]{2,3}\/)?`;
const RAIL_REFERENCE_PATTERN = new RegExp(String.raw`${RAIL_SEGMENT}([A-Z0-9]{8,})`, "i");

const MAX_MERCHANT_LENGTH = 60;
/** Bounded (max 60 chars) so failed matches cannot rescan the whole message from every start. */
const NAME = String.raw`([A-Z][A-Z0-9&'._ -]{0,59}?)`;
const NAME_STOP = String.raw`(?=\s+(?:Ref|UPI\b|via\b|Avl\b|has\b|have\b|is\b|was\b|Not\s+you|If\b|Txn|for\b|and\b|A\/?c\b|acct\b|account\b|on\s+(?:date\s+)?\d|from\s+(?:your\s+)?(?:A\/?c|acct|account)\b)|\s*[(.;,:!?]|\s*-\s|\s*$)`;
/** A "merchant" naming the user's own bank, card or account is not a counterparty. */
const OWN_ACCOUNT_WORDS = /\b(?:card|a\/?c|acct|account|bank)\b/i;

interface MerchantRule {
  source: string;
  flags: string;
  /** Only meaningful for this direction (undefined = both). */
  only?: SmsDirection;
}
const MERCHANT_RULES: readonly MerchantRule[] = [
  { source: String.raw`\b(?:to|from)\s+(?:VPA\s+)?([a-z0-9._-]+@[a-z][a-z0-9.-]*[a-z0-9])`, flags: "i" },
  { source: String.raw`${RAIL_SEGMENT}[A-Z0-9]+\/${NAME}(?=\s*[\/.;]|\s*$)`, flags: "i" },
  {
    source: String.raw`\b(?:trf\s+to|paid\s+to|sent\s+to|transfer(?:red)?\s+to|(?:NEFT|IMPS|RTGS)\s+(?:to|from))\s+${NAME}${NAME_STOP}`,
    flags: "i",
  },
  // "at" before "from": "from HDFC Bank Card XX1234 at SHOP" must yield SHOP, not the user's card.
  { source: String.raw`\bat\s+(?!your\b|the\b)${NAME}${NAME_STOP}`, flags: "i" },
  { source: String.raw`\bfrom\s+(?!your\b|the\b)${NAME}${NAME_STOP}`, flags: "i" },
  { source: String.raw`;\s*${NAME}\s+credited\b`, flags: "i", only: "debit" },
  { source: String.raw`\bto\s+(?!(?:your|ur|the)\b)${NAME}${NAME_STOP}`, flags: "i", only: "debit" },
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_WORDS =
  "january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec";
const DATE_SOURCE = [
  String.raw`\b(\d{4})-(\d{1,2})-(\d{1,2})\b`,
  String.raw`\b(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4}|\d{2})\b`,
  String.raw`\b(\d{1,2})[-\s]?(${MONTH_WORDS})(?![a-z])[-\s,]*(\d{4}|\d{2})\b`,
].join("|");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function allMatches(source: string, flags: string, text: string): RegExpExecArray[] {
  const pattern = new RegExp(source, flags.includes("g") ? flags : `${flags}g`);
  const matches: RegExpExecArray[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    matches.push(match);
    if (match[0] === "") pattern.lastIndex += 1;
  }
  return matches;
}

function isOtp(text: string): boolean {
  return OTP_PATTERNS.some((pattern) => pattern.test(text));
}

function resolveDirection(text: string): SmsDirection | null {
  let own = text.replace(CARD_TYPE_PATTERN, "card");
  for (const pattern of COUNTERPARTY_PATTERNS) own = own.replace(pattern, " ");
  const debit = DEBIT_WORDS.test(own);
  const credit = CREDIT_WORDS.test(own);
  if (debit === credit) return null;
  return debit ? "debit" : "credit";
}

type AmountResult =
  | { kind: "ok"; paise: number; contextual: boolean }
  | { kind: "none" }
  | { kind: "invalid" };

/** Converts a printed amount ("1,00,000.50") to integer paise without floating-point math. */
function toPaise(token: string): number | null {
  const match = /^(\d+(?:,\d+)*)(?:\.(\d+))?$/.exec(token);
  if (!match) return null;
  const [, integerPart, fraction = ""] = match;
  // Plain digits, Western grouping (1,234,567) or Indian grouping (12,34,567).
  const wellGrouped = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})$/.test(integerPart);
  if (!wellGrouped || fraction.length > 2) return null;
  const digits = integerPart.replace(/,/g, "").replace(/^0+(?=\d)/, "");
  if (digits.length > 8) return null;
  const paise = Number(digits) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise) || paise <= 0 || paise > MAX_AMOUNT_PAISE) return null;
  return paise;
}

function findAmount(text: string): AmountResult {
  let contextual: RegExpExecArray | null = null;
  for (const pattern of CONTEXTUAL_AMOUNT_PATTERNS) {
    const match = pattern.exec(text);
    if (match && (contextual === null || match.index < contextual.index)) contextual = match;
  }
  if (contextual) {
    const paise = toPaise(contextual[1]);
    return paise === null ? { kind: "invalid" } : { kind: "ok", paise, contextual: true };
  }
  for (const match of allMatches(ANY_AMOUNT_SOURCE, "i", text)) {
    const before = text.slice(Math.max(0, match.index - 30), match.index);
    if (NON_TRANSACTION_AMOUNT_PREFIX.test(before)) continue;
    const paise = toPaise(match[1]);
    return paise === null ? { kind: "invalid" } : { kind: "ok", paise, contextual: false };
  }
  return { kind: "none" };
}

function formatRupees(paise: number): string {
  const rupees = Math.floor(paise / 100);
  return `${rupees}.${String(paise % 100).padStart(2, "0")}`;
}

function formatMerchant(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").replace(/[\s.-]+$/, "").trim();
  if (name.length === 0 || name.length > MAX_MERCHANT_LENGTH) return null;
  if (name.includes("@")) return name.toLowerCase();
  if (/[a-z]/.test(name)) return name;
  return name
    .split(" ")
    .map((word) => (/^[A-Z]{4,}$/.test(word) ? word[0] + word.slice(1).toLowerCase() : word))
    .join(" ");
}

function findMerchant(text: string, direction: SmsDirection): string | null {
  for (const rule of MERCHANT_RULES) {
    if (rule.only !== undefined && rule.only !== direction) continue;
    for (const match of allMatches(rule.source, rule.flags, text)) {
      const merchant = formatMerchant(match[1]);
      if (merchant && !OWN_ACCOUNT_WORDS.test(merchant)) return merchant;
    }
  }
  return null;
}

function findReference(text: string): string | null {
  for (const match of allMatches(REFERENCE_SOURCE, "i", text)) {
    if (/\d/.test(match[1])) return match[1];
  }
  const rail = RAIL_REFERENCE_PATTERN.exec(text);
  return rail ? rail[1] : null;
}

function findChannel(text: string): SmsChannel | null {
  if (/\bATM\b/i.test(text)) return "atm";
  if (/\bUPI\b|\bVPA\b|[a-z0-9._-]@[a-z]/i.test(text)) return "upi";
  if (/\bIMPS\b/i.test(text)) return "imps";
  if (/\bNEFT\b/i.test(text)) return "neft";
  if (/\bRTGS\b/i.test(text)) return "rtgs";
  if (/\bcard\b/i.test(text)) return "card";
  return null;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function toIsoDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2099 || month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function dateFromMatch(match: RegExpExecArray): string | null {
  const fullYear = (raw: string): number => (raw.length === 2 ? 2000 + Number(raw) : Number(raw));
  if (match[1] !== undefined) return toIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));
  if (match[4] !== undefined) return toIsoDate(fullYear(match[6]), Number(match[5]), Number(match[4]));
  const month = MONTHS.indexOf(match[8].slice(0, 3).toLowerCase()) + 1;
  return toIsoDate(fullYear(match[9]), month, Number(match[7]));
}

/**
 * Prefers a date introduced by "on"; otherwise the first other date. Dates attached to a
 * balance ("Avl bal 01-12-26", "Bal on …", "as on/of …") are skipped.
 */
function findDate(text: string): string | null {
  let fallback: string | null = null;
  for (const match of allMatches(DATE_SOURCE, "i", text)) {
    const iso = dateFromMatch(match);
    if (iso === null) continue;
    const before = text.slice(Math.max(0, match.index - 30), match.index);
    if (/\bas\s+(?:on|of)\s+$/i.test(before)) continue;
    if (/\b(?:bal(?:ance)?|avl)\b[^.]{0,15}$/i.test(before)) continue;
    if (/\bon\s+(?:date\s+)?$/i.test(before)) return iso;
    if (fallback === null) fallback = iso;
  }
  return fallback;
}

function confidenceFor(
  merchant: string | null,
  accountLast4: string | null,
  reference: string | null,
  contextual: boolean,
): SmsConfidence {
  let base: SmsConfidence = 0.45;
  if (merchant && accountLast4 && reference) base = 0.95;
  else if (merchant && accountLast4) base = 0.84;
  else if (merchant) base = 0.68;
  return !contextual && base > 0.68 ? 0.68 : base;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Rewrites abbreviations the patterns above would misread. */
function expandAbbreviations(text: string): string {
  return text
    .replace(DR_PATTERN, "debited ")
    .replace(CR_PATTERN, "credited ")
    .replace(/\b(Pvt|Pte|Mr|Mrs|Ms|Dr)\.\s*(?=[a-z])/gi, "$1 ");
}

/** Parses one bank SMS. Pure: no I/O, no clock, no shared mutable state. */
export function parseBankSms(body: string): SmsParseResult {
  let text = expandAbbreviations(body.replace(/\s+/g, " ").trim());
  if (text.length === 0) return { ok: false, reason: "empty" };
  if (text.length > MAX_SMS_LENGTH) return { ok: false, reason: "too_long" };
  if (isOtp(text)) return { ok: false, reason: "otp" };
  if (PROMO_PATTERN.test(text)) return { ok: false, reason: "promo" };
  if (WEAK_PROMO_PATTERN.test(text) && !CONTEXTUAL_AMOUNT_PATTERNS.some((pattern) => pattern.test(text))) {
    return { ok: false, reason: "promo" };
  }
  // "… debited. Amount will be credited back in 3 days": only the debit has happened.
  text = text.replace(PROMISED_CREDIT_PATTERN, " ");
  if (REMINDER_PATTERN.test(text)) return { ok: false, reason: "no_direction" };

  const direction = resolveDirection(text);
  if (direction === null) return { ok: false, reason: "no_direction" };

  const amount = findAmount(text);
  if (amount.kind === "none") return { ok: false, reason: "no_amount" };
  if (amount.kind === "invalid") return { ok: false, reason: "invalid_amount" };

  const merchant = findMerchant(text, direction);
  const accountLast4 = ACCOUNT_PATTERN.exec(text)?.[1] ?? null;
  const reference = findReference(text);

  return {
    ok: true,
    candidate: {
      direction,
      amountPaise: amount.paise,
      amount: formatRupees(amount.paise),
      merchant,
      accountLast4,
      reference,
      date: findDate(text),
      channel: findChannel(text),
      amountIsContextual: amount.contextual,
      confidence: confidenceFor(merchant, accountLast4, reference, amount.contextual),
      categoryHint: null,
    },
  };
}
