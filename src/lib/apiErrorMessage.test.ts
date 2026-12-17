import { test } from "vitest";
import assert from "node:assert/strict";
import { getApiErrorMessage } from "./apiErrorMessage.ts";

const axiosLike = (data: unknown, message = "Request failed with status code 400") =>
  Object.assign(new Error(message), { response: { data } });

test("formats field issues from the shared error shape", () => {
  const err = axiosLike({
    success: false,
    error: "Validation failed",
    issues: { amount: ["Amount must be positive"], category: ["Category is required"] },
  });
  assert.equal(
    getApiErrorMessage(err),
    "amount: Amount must be positive; category: Category is required",
  );
});

test("form-level issues are shown without a field prefix", () => {
  const err = axiosLike({ error: "Validation failed", issues: { _form: ["Bad input"] } });
  assert.equal(getApiErrorMessage(err), "Bad input");
});

test("uses the error string when there are no issues", () => {
  assert.equal(getApiErrorMessage(axiosLike({ error: "Expense not found" })), "Expense not found");
});

test("reads the legacy { errors: flatten() } shape instead of [object Object]", () => {
  const err = axiosLike({
    errors: { formErrors: [], fieldErrors: { amount: ["Amount must be positive"] } },
  });
  assert.equal(getApiErrorMessage(err), "amount: Amount must be positive");
});

test("falls back to the Error message, then to the fallback", () => {
  assert.equal(getApiErrorMessage(new Error("Network Error")), "Network Error");
  assert.equal(getApiErrorMessage(undefined, "Try again"), "Try again");
  assert.equal(getApiErrorMessage({ response: { data: "<html>" } }, "Try again"), "Try again");
});

test("never returns [object Object]", () => {
  const weird = [axiosLike({ error: { nested: true } }), axiosLike({ issues: "x" }), { response: { data: {} } }];
  for (const err of weird) {
    assert.ok(!getApiErrorMessage(err).includes("[object Object]"));
  }
});
