import { test } from "vitest";
import assert from "node:assert/strict";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "./categories.ts";
import { SUGGESTION_RULES, suggestCategory } from "./categorySuggest.ts";

type Case = readonly [text: string, expected: ExpenseCategory | null];

function check(cases: readonly Case[]) {
  for (const [text, expected] of cases) {
    assert.equal(suggestCategory(text), expected, JSON.stringify(text));
  }
}

test("true positives: Indian merchants and generic words per category", () => {
  check([
    ["Swiggy order", "Food"],
    ["zomato", "Food"],
    ["Domino's pizza", "Food"],
    ["McDonald's", "Food"],
    ["lunch at restaurant", "Food"],
    ["Blinkit", "Groceries"],
    ["Zepto", "Groceries"],
    ["BigBasket", "Groceries"],
    ["big basket monthly", "Groceries"],
    ["DMart", "Groceries"],
    ["JioMart", "Groceries"],
    ["Uber to office", "Transport"],
    ["Ola cab", "Transport"],
    ["Rapido", "Transport"],
    ["petrol", "Transport"],
    ["bus ticket", "Transport"],
    ["FASTag recharge", "Transport"],
    ["IRCTC ticket", "Travel"],
    ["MakeMyTrip hotel", "Travel"],
    ["IndiGo flight", "Travel"],
    ["Airtel postpaid", "Bills & Utilities"],
    ["Jio recharge", "Bills & Utilities"],
    ["BESCOM", "Bills & Utilities"],
    ["electricity bill", "Bills & Utilities"],
    ["broadband", "Bills & Utilities"],
    ["house rent", "Housing"],
    ["Rent for December", "Housing"],
    ["Amazon", "Shopping"],
    ["Flipkart order", "Shopping"],
    ["Myntra", "Shopping"],
    ["Netflix", "Entertainment"],
    ["Spotify premium", "Entertainment"],
    ["BookMyShow", "Entertainment"],
    ["Apollo pharmacy", "Health"],
    ["1mg", "Health"],
    ["doctor visit", "Health"],
    ["Udemy course", "Education"],
    ["school fees", "Education"],
  ]);
});

test("Kharcha's substring false positives do not match (word boundaries)", () => {
  check([
    ["business lunch", "Food"], // "bus" must not win Transport
    ["business meeting", null], // /bus/ hit "business"
    ["current account charges", null], // /rent/ hit "current"
    ["parent teacher meeting", null], // /rent/ hit "parent"
    ["car rental", null], // "rental" is not "rent"
    ["restore phone", null], // /store/ hit "restore"
    ["coca cola", null], // /ola\b/ hit "cola"
    ["metropolitan museum", null], // /metro/ hit "metropolitan"
    ["jiomart vegetables", "Groceries"], // /jio/ filed JioMart under Bills
    ["Ubering around", null], // prefix is not a word
  ]);
});

test("unknown, empty and catch-all text returns null (never 'Other')", () => {
  check([
    ["", null],
    ["   ", null],
    ["gift for Riya", null],
    ["misc", null],
    ["transfer to friend", null],
  ]);
  assert.equal(suggestCategory(null), null);
  assert.equal(suggestCategory(undefined), null);
});

test("case, punctuation and spacing do not matter", () => {
  check([
    ["SWIGGY", "Food"],
    ["  swiggy\t\n", "Food"],
    ["UPI/123456/SWIGGY/okaxis", "Food"],
    ["zomato.com", "Food"],
    ["Swiggy*Instamart", "Groceries"],
    ["BIG   BASKET", "Groceries"],
    ["Café Coffee Day", "Food"],
    ["Prime-Video", "Entertainment"],
  ]);
});

test("unicode: accents, zero-width chars, apostrophe variants, dotted capital I", () => {
  const cp = (n: number) => String.fromCodePoint(n);
  check([
    [`Cafe${cp(0x301)} Coffee Day`, "Food"], // decomposed é
    [`Swi${cp(0x200b)}ggy`, "Food"], // zero-width space
    [`Domino${cp(0x2019)}s`, "Food"], // right single quotation mark
    [`Domino${cp(0x2bc)}s`, "Food"], // modifier letter apostrophe
    [`${cp(0x130)}RCTC`, "Travel"], // İ (Turkish dotted capital I)
    ["स्विगी", null], // non-Latin script: no rules, no crash
  ]);
});

test("a repeat of the leading category after a tie keeps the tie", () => {
  check([
    ["pizza hut tata power pizza hut", null],
    ["tata power pizza hut burger king", null],
    ["tata power pizza hut swiggy instamart big basket", null], // 2-word tie Groceries vs others
    ["pizza hut tata power apollo pharmacy", null],
  ]);
  // A longer phrase still breaks an earlier shorter tie.
  assert.equal(suggestCategory("swiggy uber swiggy instamart"), "Groceries");
});

test("the longest matching phrase wins over a shorter one", () => {
  check([
    ["Swiggy Instamart", "Groceries"], // over swiggy → Food
    ["Amazon Prime", "Entertainment"], // over amazon → Shopping
    ["Amazon Pay electricity bill", "Bills & Utilities"], // wallet ignored
    ["Ola Electric scooter", null], // not a cab, not a bill
  ]);
});

test("a tie between different categories returns null", () => {
  check([
    ["Swiggy and Uber", null],
    ["Flipkart Netflix", null],
  ]);
  // Same category twice is not a tie.
  assert.equal(suggestCategory("Swiggy Zomato"), "Food");
});

test("payment apps alone say nothing about the category", () => {
  check([
    ["Paytm", null],
    ["PhonePe payment", null],
    ["Google Pay", null],
    ["GPay to Ramesh", null],
    ["Amazon Pay", null],
    ["UPI", null],
  ]);
});

test("very long input is bounded and still handled", () => {
  assert.equal(suggestCategory(`${"x ".repeat(5000)}swiggy`), null);
  assert.equal(suggestCategory(`swiggy ${"x ".repeat(5000)}`), "Food");
});

test("rule table invariants: canonical categories, no 'Other', no duplicate keyword", () => {
  const seen = new Map<string, ExpenseCategory>();
  for (const [category, keywords] of Object.entries(SUGGESTION_RULES)) {
    assert.ok((EXPENSE_CATEGORIES as readonly string[]).includes(category), category);
    assert.notEqual(category, "Other");
    for (const keyword of keywords) {
      assert.match(keyword, /^[a-z0-9]+(?: [a-z0-9]+)*$/, `normalised keyword: ${keyword}`);
      assert.ok(!seen.has(keyword), `duplicate keyword ${keyword} (${seen.get(keyword)} / ${category})`);
      seen.set(keyword, category as ExpenseCategory);
    }
  }
});
