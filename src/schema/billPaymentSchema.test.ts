import { describe, expect, it } from "vitest";
import { billPaymentSchema } from "./billPaymentSchema";

const valid = {
  amount: 500,
  paidOn: "2026-12-05",
  note: "UPI",
  idempotencyKey: "3f0a8a52-6b7c-4d1e-9f2a-1c2b3d4e5f60",
};

const fieldErrors = (input: unknown) => {
  const result = billPaymentSchema.safeParse(input);
  expect(result.success).toBe(false);
  return result.error!.flatten().fieldErrors;
};

describe("billPaymentSchema", () => {
  it("accepts a valid payment and trims the note", () => {
    const result = billPaymentSchema.safeParse({ ...valid, note: "  UPI  " });
    expect(result.success).toBe(true);
    expect(result.data!.note).toBe("UPI");
  });

  it("makes the note optional", () => {
    expect(billPaymentSchema.safeParse({ ...valid, note: undefined }).success).toBe(true);
  });

  it("rejects zero, negative and over-precise amounts", () => {
    expect(fieldErrors({ ...valid, amount: 0 }).amount).toBeDefined();
    expect(fieldErrors({ ...valid, amount: -1 }).amount).toBeDefined();
    expect(fieldErrors({ ...valid, amount: 1.234 }).amount).toBeDefined();
  });

  it("rejects malformed and impossible dates", () => {
    expect(fieldErrors({ ...valid, paidOn: "05/12/2026" }).paidOn).toBeDefined();
    expect(fieldErrors({ ...valid, paidOn: "2026-02-30" }).paidOn).toBeDefined();
  });

  it("requires a UUID idempotency key", () => {
    expect(fieldErrors({ ...valid, idempotencyKey: undefined }).idempotencyKey).toBeDefined();
    expect(fieldErrors({ ...valid, idempotencyKey: "abc" }).idempotencyKey).toBeDefined();
  });

  it("rejects a note over 200 characters", () => {
    expect(fieldErrors({ ...valid, note: "x".repeat(201) }).note).toBeDefined();
  });
});
