import { test } from "vitest";
import assert from "node:assert/strict";
import {
  MAX_AMOUNT,
  amountSchema,
  decimalTextToPaise,
  formatINR,
  paiseToDecimalString,
  parseAmountInput,
  toPaise,
} from "./money.ts";

test("toPaise converts values with at most 2 decimals to exact integer paise", () => {
  assert.equal(toPaise(1), 100);
  assert.equal(toPaise(12.5), 1250);
  assert.equal(toPaise(0.01), 1);
  assert.equal(toPaise(1.1), 110); // 1.1 * 100 = 110.00000000000001
  assert.equal(toPaise(0.1 + 0.2), 30); // 0.30000000000000004
  assert.equal(toPaise(MAX_AMOUNT), MAX_AMOUNT * 100);
  assert.equal(toPaise(9_999_999.99), 999_999_999);
});

test("toPaise rejects more than 2 decimals and non-finite values", () => {
  assert.equal(toPaise(1.005), null);
  assert.equal(toPaise(0.001), null);
  assert.equal(toPaise(12.345), null);
  assert.equal(toPaise(Number.NaN), null);
  assert.equal(toPaise(Number.POSITIVE_INFINITY), null);
});

test("paiseToDecimalString is exact and always has 2 decimals", () => {
  assert.equal(paiseToDecimalString(1), "0.01");
  assert.equal(paiseToDecimalString(30), "0.30");
  assert.equal(paiseToDecimalString(1250), "12.50");
  assert.equal(paiseToDecimalString(100), "1.00");
  assert.equal(paiseToDecimalString(999_999_999), "9999999.99");
});

test("amountSchema outputs an exact decimal string for valid amounts", () => {
  assert.equal(amountSchema.parse(250), "250.00");
  assert.equal(amountSchema.parse(0.1 + 0.2), "0.30");
  assert.equal(amountSchema.parse(0.01), "0.01");
  assert.equal(amountSchema.parse(MAX_AMOUNT), "10000000.00");
});

test("amountSchema rejects zero, negatives, >2 decimals, over max, NaN, Infinity, strings", () => {
  for (const bad of [
    0,
    -1,
    1.005,
    0.001,
    MAX_AMOUNT + 0.01,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    "100",
    null,
  ]) {
    assert.equal(amountSchema.safeParse(bad).success, false, String(bad));
  }
});

test("amountSchema explains a decimal-places failure", () => {
  const result = amountSchema.safeParse(1.005);
  assert.equal(result.success, false);
  assert.match(result.error!.issues[0].message, /2 decimal/);
});

test("amountSchema says 'at least ₹0.01' for positive amounts that round to 0 paise", () => {
  const tiny = amountSchema.safeParse(1e-9);
  assert.equal(tiny.success, false);
  assert.match(tiny.error!.issues[0].message, /at least ₹0\.01/);
});

test("parseAmountInput accepts plain rupee strings with up to 2 decimals", () => {
  assert.equal(parseAmountInput("250"), 250);
  assert.equal(parseAmountInput(" 12.5 "), 12.5);
  assert.equal(parseAmountInput("0.01"), 0.01);
  assert.equal(parseAmountInput("10000000"), MAX_AMOUNT);
});

test("parseAmountInput rejects empty, zero, >2 decimals, over max and junk", () => {
  for (const bad of [
    "",
    "0",
    "0.00",
    "1.005",
    "-5",
    "1e3",
    "abc",
    "1,000",
    "10000000.01",
    ".",
  ]) {
    assert.equal(parseAmountInput(bad), null, bad);
  }
});

test("formatINR uses Indian grouping, rupee sign and 2 decimals", () => {
  assert.equal(formatINR(123456.5), "₹1,23,456.50");
  assert.equal(formatINR("250.00"), "₹250.00");
  assert.equal(formatINR(0), "₹0.00");
});

test("formatINR shows a dash for non-numeric input instead of ₹NaN", () => {
  assert.equal(formatINR("abc"), "—");
  assert.equal(formatINR(Number.NaN), "—");
});

test("decimalTextToPaise reads NUMERIC text as exact integer paise", () => {
  for (const [text, paise] of [
    ["12.50", 1250],
    ["0.10", 10],
    ["0.1", 10],
    ["7", 700],
    ["123456789.99", 12345678999],
    [" 5.05 ", 505],
  ] as const) {
    assert.equal(decimalTextToPaise(text), paise, text);
  }
});

test("decimalTextToPaise rejects non-text, signs, exponents and extra decimals", () => {
  for (const value of [null, undefined, 12.5, "", "abc", "-1.00", "+1", "1e3", "1.005", "1.", ".5", "1,000"]) {
    assert.equal(decimalTextToPaise(value), null, String(value));
  }
});
