// Tests for the pure bank-SMS parser. Every sample below is synthetic: account numbers,
// VPAs, references, merchants and phone numbers are invented and belong to no real person.
import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
  MAX_AMOUNT_PAISE,
  MAX_SMS_LENGTH,
  parseBankSms,
  type SmsRejectReason,
  type SmsTransactionCandidate,
} from "./smsParser.ts";

type CandidateFields = Omit<SmsTransactionCandidate, "categoryHint">;

const candidate = (fields: CandidateFields): SmsTransactionCandidate => ({
  ...fields,
  categoryHint: null,
});

interface AcceptCase {
  name: string;
  sms: string;
  expected: SmsTransactionCandidate;
}

interface RejectCase {
  name: string;
  sms: string;
  reason: SmsRejectReason;
}

const acceptCases: AcceptCase[] = [
  // ---- Debits -------------------------------------------------------------
  {
    name: "HDFC UPI 'Sent Rs … To vpa'",
    sms: "Sent Rs.250.00 From HDFC Bank A/C *1234 To tastybites@axisbank On 08/12/26 Ref 634512345678 Not You? Call 1800-000-0000/SMS BLOCK UPI to 9000000000",
    expected: candidate({
      direction: "debit", amountPaise: 25000, amount: "250.00", merchant: "tastybites@axisbank",
      accountLast4: "1234", reference: "634512345678", date: "2026-12-08", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "HDFC UPI 'debited from A/c … credited to VPA' resolves to debit (Kharcha rejects this)",
    sms: "Rs.1,499.00 debited from A/c XX1234 on 09-12-26 and credited to VPA bookmart@okhdfcbank (UPI Ref No 634598765432). Not you? Call 1800-000-0000",
    expected: candidate({
      direction: "debit", amountPaise: 149900, amount: "1499.00", merchant: "bookmart@okhdfcbank",
      accountLast4: "1234", reference: "634598765432", date: "2026-12-09", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "HDFC card spend with ISO timestamp",
    sms: "Spent Rs.2,350.75 On HDFC Bank Card 5678 At BOOK MART On 2026-12-07:19:42:10 Not You? Call 1800-000-0000",
    expected: candidate({
      direction: "debit", amountPaise: 235075, amount: "2350.75", merchant: "Book Mart",
      accountLast4: "5678", reference: null, date: "2026-12-07", channel: "card",
      amountIsContextual: true, confidence: 0.84,
    }),
  },
  {
    name: "SBI UPI 'debited by 500.0 … trf to … Refno' (no currency, ddMMMyy date)",
    sms: "Dear UPI user A/C X1234 debited by 500.0 on date 10Dec26 trf to CHAI POINT Refno 634511112222. If not u? call 1800-000-0000. -SBI",
    expected: candidate({
      direction: "debit", amountPaise: 50000, amount: "500.00", merchant: "Chai Point",
      accountLast4: "1234", reference: "634511112222", date: "2026-12-10", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "SBI ATM withdrawal ignores the available balance",
    sms: "Dear Customer, Rs.2000 withdrawn from A/c XX1234 on 06Dec26 at SBI ATM. Txn# 4321. Avl Bal Rs.15,230.50. If not done by you, call 1800-000-0000 -SBI",
    expected: candidate({
      direction: "debit", amountPaise: 200000, amount: "2000.00", merchant: "SBI ATM",
      accountLast4: "1234", reference: null, date: "2026-12-06", channel: "atm",
      amountIsContextual: true, confidence: 0.84,
    }),
  },
  {
    name: "ICICI 'debited for Rs …; MERCHANT credited. UPI:ref' resolves to debit",
    sms: "ICICI Bank Acct XX123 debited for Rs 1,250.00 on 05-Dec-26; FRESHMART STORES credited. UPI:634533334444. Call 1800-000-0000 for dispute. SMS BLOCK 123 to 9000000000",
    expected: candidate({
      direction: "debit", amountPaise: 125000, amount: "1250.00", merchant: "Freshmart Stores",
      accountLast4: "123", reference: "634533334444", date: "2026-12-05", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Axis IMPS 'for IMPS/ref/NAME'",
    sms: "INR 15,000.00 debited from A/c no. XX4321 on 04-12-2026 for IMPS/634577778888/ACME TRADERS. Avl Bal INR 42,100.25. Not you? SMS BLOCK 4321 to 9000000000 - Axis Bank",
    expected: candidate({
      direction: "debit", amountPaise: 1500000, amount: "15000.00", merchant: "Acme Traders",
      accountLast4: "4321", reference: "634577778888", date: "2026-12-04", channel: "imps",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Kotak UPI 'Sent Rs … from Kotak Bank AC X… to vpa'",
    sms: "Sent Rs.320.00 from Kotak Bank AC X9876 to chaiwala@ybl on 03-12-26.UPI Ref 634500001111",
    expected: candidate({
      direction: "debit", amountPaise: 32000, amount: "320.00", merchant: "chaiwala@ybl",
      accountLast4: "9876", reference: "634500001111", date: "2026-12-03", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "HDFC NEFT debit with alphanumeric UTR",
    sms: "Rs.25,000.00 has been debited from A/c XX1234 towards NEFT to ACME PROPERTIES on 01-12-26. UTR HDFCN52026120112345. Avl bal Rs.10,500.00",
    expected: candidate({
      direction: "debit", amountPaise: 2500000, amount: "25000.00", merchant: "Acme Properties",
      accountLast4: "1234", reference: "HDFCN52026120112345", date: "2026-12-01", channel: "neft",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Avl bal before the transaction amount (Kharcha regression)",
    sms: "Avl bal INR 8,000. A/C X3381 debited by INR 200.00 to VPA cafe@upi Ref 123456789012",
    expected: candidate({
      direction: "debit", amountPaise: 20000, amount: "200.00", merchant: "cafe@upi",
      accountLast4: "3381", reference: "123456789012", date: null, channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "RTGS with Indian digit grouping and dd.mm.yyyy date",
    sms: "Rs 1,00,000.00 debited from A/c XX5555 on 02.12.2026 via RTGS to ACME MOTORS. UTR AXISR52026120200001",
    expected: candidate({
      direction: "debit", amountPaise: 10000000, amount: "100000.00", merchant: "Acme Motors",
      accountLast4: "5555", reference: "AXISR52026120200001", date: "2026-12-02", channel: "rtgs",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Credit-card spend with a 'never share your OTP' footer is not treated as OTP",
    sms: "Rs.75.00 spent on your SBI Credit Card ending 4455 at CAFE MOCHA on 11/12/26. Never share your OTP, PIN or CVV with anyone.",
    expected: candidate({
      direction: "debit", amountPaise: 7500, amount: "75.00", merchant: "Cafe Mocha",
      accountLast4: "4455", reference: null, date: "2026-12-11", channel: "card",
      amountIsContextual: true, confidence: 0.84,
    }),
  },
  {
    name: "Axis card spend with 'dd MMM yyyy' date and Avl Limit",
    sms: "INR 349.00 spent on Axis Bank Card no. XX8899 on 15 Nov 2026 at STREAMFLIX. Avl Limit: INR 45,000.00",
    expected: candidate({
      direction: "debit", amountPaise: 34900, amount: "349.00", merchant: "Streamflix",
      accountLast4: "8899", reference: null, date: "2026-11-15", channel: "card",
      amountIsContextual: true, confidence: 0.84,
    }),
  },
  {
    name: "Kharcha regression: debit by INR to VPA with date",
    sms: "A/C X3381 debited by INR 2,480.00 to VPA zomato@pay Ref 123456789012 on 04-10-2026",
    expected: candidate({
      direction: "debit", amountPaise: 248000, amount: "2480.00", merchant: "zomato@pay",
      accountLast4: "3381", reference: "123456789012", date: "2026-10-04", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Kharcha regression: merchant stops before 'via UPI', mixed case kept",
    sms: "Rs. 499.00 debited from A/c XX1234 at Book Mart via UPI. Ref 9876543210. Avl bal Rs. 12000.",
    expected: candidate({
      direction: "debit", amountPaise: 49900, amount: "499.00", merchant: "Book Mart",
      accountLast4: "1234", reference: "9876543210", date: null, channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Kharcha regression: bare card spend stays low-confidence",
    sms: "Rs. 92.50 was spent on your card",
    expected: candidate({
      direction: "debit", amountPaise: 9250, amount: "92.50", merchant: null,
      accountLast4: null, reference: null, date: null, channel: "card",
      amountIsContextual: true, confidence: 0.45,
    }),
  },
  {
    name: "Exactly ₹1 crore is accepted",
    sms: "Rs 1,00,00,000.00 debited from A/c XX1234 on 01-12-26 via NEFT to ACME ESTATES. UTR HDFCN52026120100009",
    expected: candidate({
      direction: "debit", amountPaise: MAX_AMOUNT_PAISE, amount: "10000000.00", merchant: "Acme Estates",
      accountLast4: "1234", reference: "HDFCN52026120100009", date: "2026-12-01", channel: "neft",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  // ---- Credits ------------------------------------------------------------
  {
    name: "Salary NEFT credit",
    sms: "Your A/c XX1234 is credited with INR 85,000.00 on 30-11-2026 by NEFT from ACME TECHNOLOGIES PVT LTD. UTR CITIN52026113000042. Avl Bal INR 1,02,340.15",
    expected: candidate({
      direction: "credit", amountPaise: 8500000, amount: "85000.00", merchant: "Acme Technologies PVT LTD",
      accountLast4: "1234", reference: "CITIN52026113000042", date: "2026-11-30", channel: "neft",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Kotak IMPS received",
    sms: "Rs 4,500.00 received in your Kotak Bank A/c X9876 from ACME SUPPLIES via IMPS on 29-11-26. Ref 634522223333",
    expected: candidate({
      direction: "credit", amountPaise: 450000, amount: "4500.00", merchant: "Acme Supplies",
      accountLast4: "9876", reference: "634522223333", date: "2026-11-29", channel: "imps",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "ICICI UPI credit from a VPA",
    sms: "Dear Customer, Acct XX123 is credited with Rs 600.00 on 28-Nov-26 from friend.pay@okicici. UPI:634566667777-ICICI Bank",
    expected: candidate({
      direction: "credit", amountPaise: 60000, amount: "600.00", merchant: "friend.pay@okicici",
      accountLast4: "123", reference: "634566667777", date: "2026-11-28", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Credit whose sender side says 'debited from VPA' resolves to credit",
    sms: "Rs.600.00 credited to A/c XX1234 on 28-11-26 (debited from VPA friend.pay@okicici). UPI Ref 634566667777",
    expected: candidate({
      direction: "credit", amountPaise: 60000, amount: "600.00", merchant: "friend.pay@okicici",
      accountLast4: "1234", reference: "634566667777", date: "2026-11-28", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Merchant refund credited ('Refund' is not read as a reference)",
    sms: "Refund of Rs.1,299.00 from FRESHMART STORES has been credited to your A/c XX1234 on 27-11-2026. Ref 634588889999",
    expected: candidate({
      direction: "credit", amountPaise: 129900, amount: "1299.00", merchant: "Freshmart Stores",
      accountLast4: "1234", reference: "634588889999", date: "2026-11-27", channel: null,
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Failed ATM transaction reversed",
    sms: "Rs.2000.00 reversed to your A/c XX1234 on 07-12-26 for failed ATM txn. Ref 634500002222",
    expected: candidate({
      direction: "credit", amountPaise: 200000, amount: "2000.00", merchant: null,
      accountLast4: "1234", reference: "634500002222", date: "2026-12-07", channel: "atm",
      amountIsContextual: true, confidence: 0.45,
    }),
  },
  {
    name: "Kharcha regression: contextual credit",
    sms: "A/C X3381 credited by INR 500.00 from ACME Ref 123456789012",
    expected: candidate({
      direction: "credit", amountPaise: 50000, amount: "500.00", merchant: "Acme",
      accountLast4: "3381", reference: "123456789012", date: null, channel: null,
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "Kharcha regression: non-contextual amount caps confidence at 0.68",
    sms: "Credited to A/C X3381 from ACME. Ref 123456789012. INR 500.00",
    expected: candidate({
      direction: "credit", amountPaise: 50000, amount: "500.00", merchant: "Acme",
      accountLast4: "3381", reference: "123456789012", date: null, channel: null,
      amountIsContextual: false, confidence: 0.68,
    }),
  },
  // ---- Review follow-ups --------------------------------------------------
  {
    name: "'Rs:' currency prefix",
    sms: "Rs:100.00 debited from A/c *1234 on 03-12-2026 to VPA shop@ybl",
    expected: candidate({
      direction: "debit", amountPaise: 10000, amount: "100.00", merchant: "shop@ybl",
      accountLast4: "1234", reference: null, date: "2026-12-03", channel: "upi",
      amountIsContextual: true, confidence: 0.84,
    }),
  },
  {
    name: "'Debited for Rs:' with 'Ref no'",
    sms: "A/c *1234 Debited for Rs:250.00 on 03-12-2026 by UPI Ref no 634512340000",
    expected: candidate({
      direction: "debit", amountPaise: 25000, amount: "250.00", merchant: null,
      accountLast4: "1234", reference: "634512340000", date: "2026-12-03", channel: "upi",
      amountIsContextual: true, confidence: 0.45,
    }),
  },
  {
    name: "promo word inside a merchant name does not reject a real spend",
    sms: "Rs 100.00 spent on card XX1234 at DISCOUNT MART on 03-12-26",
    expected: candidate({
      direction: "debit", amountPaise: 10000, amount: "100.00", merchant: "Discount Mart",
      accountLast4: "1234", reference: null, date: "2026-12-03", channel: "card",
      amountIsContextual: true, confidence: 0.84,
    }),
  },
  {
    name: "'from <own bank card>' is not the merchant",
    sms: "Rs 320.00 debited from HDFC Bank Card XX1234 at BOOK MART on 03-12-26",
    expected: candidate({
      direction: "debit", amountPaise: 32000, amount: "320.00", merchant: "Book Mart",
      accountLast4: "1234", reference: null, date: "2026-12-03", channel: "card",
      amountIsContextual: true, confidence: 0.84,
    }),
  },
  {
    name: "'from <own bank account>' alone gives no merchant",
    sms: "Rs 320.00 debited from Kotak Bank AC X9876 on 03-12-26",
    expected: candidate({
      direction: "debit", amountPaise: 32000, amount: "320.00", merchant: null,
      accountLast4: "9876", reference: null, date: "2026-12-03", channel: null,
      amountIsContextual: true, confidence: 0.45,
    }),
  },
  {
    name: "'; Reward points credited' neither flips direction nor becomes the merchant",
    sms: "Rs 100.00 spent at CAFE MOCHA; Reward points credited 50. Card XX1234",
    expected: candidate({
      direction: "debit", amountPaise: 10000, amount: "100.00", merchant: "Cafe Mocha",
      accountLast4: "1234", reference: null, date: null, channel: "card",
      amountIsContextual: true, confidence: 0.84,
    }),
  },
  {
    name: "'sent to NAME'",
    sms: "Rs 250.00 sent to CHAI POINT via UPI Ref 634500003333",
    expected: candidate({
      direction: "debit", amountPaise: 25000, amount: "250.00", merchant: "Chai Point",
      accountLast4: null, reference: "634500003333", date: null, channel: "upi",
      amountIsContextual: true, confidence: 0.68,
    }),
  },
  {
    name: "bare 'to NAME' on a debit",
    sms: "Rs 100.00 debited from A/c XX1234 on 03-12-26 to ACME TRADERS. Ref 634500004444",
    expected: candidate({
      direction: "debit", amountPaise: 10000, amount: "100.00", merchant: "Acme Traders",
      accountLast4: "1234", reference: "634500004444", date: "2026-12-03", channel: null,
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "'Info: UPI/DR/<ref>/NAME/BANK'",
    sms: "Rs 450.00 debited from A/c XX1234 on 03-12-26. Info: UPI/DR/634500005555/ACME CAFE/HDFC",
    expected: candidate({
      direction: "debit", amountPaise: 45000, amount: "450.00", merchant: "Acme Cafe",
      accountLast4: "1234", reference: "634500005555", date: "2026-12-03", channel: "upi",
      amountIsContextual: true, confidence: 0.95,
    }),
  },
  {
    name: "'and credited to NAME A/c …' is the counterparty side",
    sms: "Rs 500.00 debited from A/c XX1234 on 03-12-26 and credited to ACME TRADERS A/c 998877. Ref 634500006666",
    expected: candidate({
      direction: "debit", amountPaise: 50000, amount: "500.00", merchant: "Acme Traders",
      accountLast4: "1234", reference: "634500006666", date: "2026-12-03", channel: null,
      amountIsContextual: true, confidence: 0.95,
    }),
  },
];

const rejectCases: RejectCase[] = [
  { name: "empty string", sms: "", reason: "empty" },
  { name: "whitespace only", sms: "   \n\t ", reason: "empty" },
  {
    name: "longer than MAX_SMS_LENGTH",
    sms: "Rs 100.00 debited from A/c XX1234. " + "x".repeat(MAX_SMS_LENGTH),
    reason: "too_long",
  },
  { name: "OTP 'is <code>' (Kharcha)", sms: "Your OTP is 482991 for a Rs 900 transaction. Do not share.", reason: "otp" },
  {
    name: "OTP '<code> is your OTP' for a card txn",
    sms: "482991 is your OTP for txn of Rs 900.00 at FRESHMART on HDFC Bank card XX5678. Valid for 5 mins. Do not share with anyone.",
    reason: "otp",
  },
  {
    name: "OTP-style authorisation identified by validity window",
    sms: "Use 4829 to authorise Rs 1,500.00 debit on card XX5678. Valid for 3 min.",
    reason: "otp",
  },
  { name: "cashback promo (Kharcha)", sms: "Rs 500 cashback offer. Shop now and save.", reason: "promo" },
  {
    name: "pre-approved loan promo",
    sms: "Congratulations! You have a pre-approved personal loan of Rs 5,00,000. Apply now. T&C apply.",
    reason: "promo",
  },
  {
    name: "ambiguous movement on the user's own account (Kharcha)",
    sms: "Rs 500 debited and then credited to your account.",
    reason: "no_direction",
  },
  {
    name: "EMI reminder (future tense)",
    sms: "EMI of Rs 12,345.00 for Loan A/c XX7788 will be debited on 05-01-2027. Please maintain sufficient balance.",
    reason: "no_direction",
  },
  {
    name: "credit-card due reminder",
    sms: "Payment of Rs 5,000.00 is due on 15-12-26 for Credit Card XX5678. Minimum amount due Rs 250.00.",
    reason: "no_direction",
  },
  {
    name: "balance-only alert",
    sms: "Avl Bal in A/c XX1234 is Rs 12,345.67 as on 10-12-26. -Axis Bank",
    reason: "no_direction",
  },
  {
    name: "debit alert without any amount",
    sms: "Your A/c XX1234 has been debited. Call 1800-000-0000 if not done by you.",
    reason: "no_amount",
  },
  {
    name: "debit alert whose only amount is the balance",
    sms: "Your A/c XX1234 is debited. Avl Bal Rs 5,000.00",
    reason: "no_amount",
  },
  { name: "zero amount (Kharcha)", sms: "INR 0 debited from your account.", reason: "invalid_amount" },
  { name: "oversized amount (Kharcha)", sms: "INR 999999999 debited from your account.", reason: "invalid_amount" },
  {
    name: "one paisa over ₹1 crore",
    sms: "Rs 1,00,00,000.01 debited from A/c XX1234",
    reason: "invalid_amount",
  },
  { name: "three decimal places", sms: "Rs 10.005 debited from A/c XX1234", reason: "invalid_amount" },
  { name: "mixed digit grouping", sms: "Rs 1,000,00 debited from A/c XX1234", reason: "invalid_amount" },
  { name: "short digit group", sms: "Rs 1,00 debited from A/c XX1234", reason: "invalid_amount" },
  { name: "OTP code after the amount", sms: "OTP for debit of Rs 500 at SHOP is 123456. Do not share.", reason: "otp" },
  { name: "'<code> is OTP' without 'your'", sms: "123456 is OTP for txn of Rs 500 debited from card XX1234 at SHOP", reason: "otp" },
  { name: "'use code <code> to authorise'", sms: "Use code 123456 to authorise debit of Rs 500 from A/c XX1234", reason: "otp" },
];

describe("parseBankSms: accepted transactions", () => {
  for (const { name, sms, expected } of acceptCases) {
    test(name, () => {
      assert.deepEqual(parseBankSms(sms), { ok: true, candidate: expected });
    });
  }
});

describe("parseBankSms: rejections carry a typed reason", () => {
  for (const { name, sms, reason } of rejectCases) {
    test(name, () => {
      assert.deepEqual(parseBankSms(sms), { ok: false, reason });
    });
  }
});

const dateOf = (sms: string): string | null => {
  const result = parseBankSms(sms);
  assert.equal(result.ok, true, `expected a transaction for: ${sms}`);
  return result.ok ? result.candidate.date : null;
};

describe("parseBankSms: transaction date", () => {
  const dateCases: Array<{ name: string; sms: string; date: string | null }> = [
    { name: "impossible calendar date gives null", sms: "Rs 100.00 debited from A/c XX1234 on 31-02-26 to VPA shop@ybl", date: null },
    { name: "leap day in a leap year", sms: "Rs 100.00 debited from A/c XX1234 on 29-02-28 to VPA shop@ybl", date: "2028-02-29" },
    { name: "leap day in a common year gives null", sms: "Rs 100.00 debited from A/c XX1234 on 29-02-27 to VPA shop@ybl", date: null },
    { name: "4-digit year outside 2000-2099 gives null", sms: "Rs 100.00 debited from A/c XX1234 on 03-12-1999 to VPA shop@ybl", date: null },
    {
      name: "transaction 'on' date wins over balance 'as on' date",
      sms: "Avl Bal as on 01-12-26 Rs 5,000.00. Rs 100.00 debited from A/c XX1234 on 03-12-26 to VPA shop@ybl",
      date: "2026-12-03",
    },
    { name: "date without 'on' is still found", sms: "Rs 100.00 debited from A/c XX1234 to VPA shop@ybl. 03/12/2026 10:15", date: "2026-12-03" },
    { name: "no date at all gives null", sms: "Rs 100.00 debited from A/c XX1234 to VPA shop@ybl", date: null },
    {
      name: "'Bal on <date>' is not the transaction date",
      sms: "Rs 100.00 debited from A/c XX1234 to VPA shop@ybl. Bal on 01-12-26 Rs 500.00. Txn on 03-12-26",
      date: "2026-12-03",
    },
    {
      name: "balance date without 'on' is ignored",
      sms: "Avl bal 01-12-26: Rs 500.00. Rs 100.00 debited from A/c XX1234 to VPA shop@ybl",
      date: null,
    },
    {
      name: "a word starting with a month name is not a month",
      sms: "Rs 100.00 spent at 5 Marketing 26 SHOP from A/c XX1234",
      date: null,
    },
  ];
  for (const { name, sms, date } of dateCases) {
    test(name, () => {
      assert.equal(dateOf(sms), date);
    });
  }
});

describe("parseBankSms: exact money", () => {
  const moneyCases: Array<{ text: string; paise: number; amount: string }> = [
    { text: "0.29", paise: 29, amount: "0.29" },
    { text: "1.1", paise: 110, amount: "1.10" },
    { text: "1,234.56", paise: 123456, amount: "1234.56" },
    { text: "12,34,567", paise: 123456700, amount: "1234567.00" },
  ];
  for (const { text, paise, amount } of moneyCases) {
    test(`Rs ${text} -> ${paise} paise`, () => {
      const result = parseBankSms(`Rs ${text} debited from A/c XX1234 to VPA shop@ybl`);
      assert.equal(result.ok, true);
      if (!result.ok) return;
      assert.equal(result.candidate.amountPaise, paise);
      assert.equal(result.candidate.amount, amount);
      assert.ok(Number.isSafeInteger(result.candidate.amountPaise));
    });
  }

  test("amount with a '/-' suffix is contextual", () => {
    const result = parseBankSms("Rs 2000/- debited from A/c XX1234 to VPA shop@ybl");
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.candidate.amountPaise, 200000);
    assert.equal(result.candidate.amountIsContextual, true);
  });
});

describe("parseBankSms: wording added for SMS import", () => {
  const parsed = (sms: string) => {
    const result = parseBankSms(sms);
    return result.ok ? result.candidate : result.reason;
  };

  test("Dr./Cr. are read as debited/credited", () => {
    assert.partialDeepStrictEqual(
      parsed("Rs.500.00 Dr. from A/C XXXXXX1234 and Cr. to chaiwala@ybl. Ref:634500007777. AvlBal:Rs9000.00(2026:12:03)"),
      { direction: "debit", amount: "500.00", merchant: "chaiwala@ybl", accountLast4: "1234", reference: "634500007777" },
    );
    assert.partialDeepStrictEqual(
      parsed("Your A/c XX1234 is Cr. with INR 750.00 on 03-12-26 from ACME SUPPLIES. Ref 634500008888"),
      { direction: "credit", amount: "750.00", merchant: "Acme Supplies", date: "2026-12-03" },
    );
    assert.partialDeepStrictEqual(parsed("A/c XX1234 Dr INR 90.00 at CAFE MOCHA on 03-12-26"), {
      direction: "debit",
      amount: "90.00",
      merchant: "Cafe Mocha",
    });
  });

  test("a doctor and a crore are not Dr./Cr.", () => {
    assert.partialDeepStrictEqual(
      parsed("Rs 800.00 paid to Dr. Sharma Clinic from A/c XX1234 on 03-12-26"),
      { direction: "debit", merchant: "Dr Sharma Clinic" },
    );
    assert.equal(parsed("Home loan of Rs 1 Cr in 5 minutes for you"), "no_direction");
  });

  test("a full stop inside 'Pvt. Ltd.' does not cut the name", () => {
    assert.partialDeepStrictEqual(
      parsed("INR 85,000.00 credited to A/c XX1234 on 30-11-26 by NEFT from ACME TECHNOLOGIES PVT. LTD. UTR CITIN52026113000042"),
      { merchant: "Acme Technologies PVT LTD", reference: "CITIN52026113000042" },
    );
  });

  test("a debit that promises a later refund is still a debit", () => {
    assert.partialDeepStrictEqual(
      parsed("Rs 500.00 debited from A/c XX1234 on 03-12-26 for failed UPI txn. Amount will be credited back within 3 days."),
      { direction: "debit", amount: "500.00" },
    );
  });

  test("a promise of money alone is not a transaction", () => {
    assert.equal(parsed("Your UPI txn of Rs 500.00 failed. If debited, amount will be refunded in 3 days."), "no_direction");
    assert.equal(parsed("Refund of Rs 500.00 will be credited to your A/c XX1234 in 5 days."), "no_direction");
  });

  test("a long unmasked or part-masked account number gives its last digits", () => {
    assert.partialDeepStrictEqual(parsed("Rs 100.00 debited from A/c 123456789012 on 03-12-26"), { accountLast4: "9012" });
    assert.partialDeepStrictEqual(parsed("Rs 100.00 debited from A/c 12XXXXXX9012 on 03-12-26"), { accountLast4: "9012" });
  });
});

describe("parseBankSms: purity", () => {
  test("same input gives deep-equal output on repeated calls", () => {
    const sms = acceptCases[0].sms;
    assert.deepEqual(parseBankSms(sms), parseBankSms(sms));
  });

  test("interleaving different inputs does not change results", () => {
    const [a, b] = [acceptCases[0].sms, acceptCases[5].sms];
    const first = parseBankSms(a);
    parseBankSms(b);
    assert.deepEqual(parseBankSms(a), first);
  });

  test("adversarial merchant text near the length cap stays fast", () => {
    const sms = "Rs 100.00 debited " + "at a ".repeat(790) + "#";
    assert.ok(sms.length <= MAX_SMS_LENGTH);
    const started = performance.now();
    parseBankSms(sms);
    assert.ok(performance.now() - started < 1000, "parse took over 1s");
  });

  test("categoryHint is always null (filled later by suggestCategory)", () => {
    for (const { sms } of acceptCases) {
      const result = parseBankSms(sms);
      assert.ok(result.ok);
      assert.equal(result.candidate.categoryHint, null);
    }
  });
});
