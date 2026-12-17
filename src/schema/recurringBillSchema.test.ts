import { describe, expect, it } from "vitest";
import { recurringBillSchema } from "./recurringBillSchema";

const valid = {
  name: "Rent",
  category: "Housing",
  amount: 15000,
  frequency: "monthly",
  startDate: "2026-12-01",
};

const errorFor = (input: unknown) => {
  const result = recurringBillSchema.safeParse(input);
  expect(result.success).toBe(false);
  return result.error!.flatten().fieldErrors;
};

describe("recurringBillSchema", () => {
  it("accepts a valid bill and trims the name", () => {
    const result = recurringBillSchema.safeParse({ ...valid, name: "  Rent  " });
    expect(result.success).toBe(true);
    expect(result.data!.name).toBe("Rent");
  });

  it("makes category optional", () => {
    const withoutCategory = { ...valid, category: undefined };
    expect(recurringBillSchema.safeParse(withoutCategory).success).toBe(true);
  });

  it("rejects a blank name", () => {
    expect(errorFor({ ...valid, name: "   " }).name).toBeDefined();
  });

  it("rejects zero, negative, too-large and over-precise amounts", () => {
    expect(errorFor({ ...valid, amount: 0 }).amount).toBeDefined();
    expect(errorFor({ ...valid, amount: -5 }).amount).toBeDefined();
    expect(errorFor({ ...valid, amount: 1000000.01 }).amount).toBeDefined();
    expect(errorFor({ ...valid, amount: 10.005 }).amount).toBeDefined();
  });

  it("accepts amounts with two decimals", () => {
    expect(recurringBillSchema.safeParse({ ...valid, amount: 499.99 }).success).toBe(true);
  });

  it("rejects an unknown frequency", () => {
    expect(errorFor({ ...valid, frequency: "daily" }).frequency).toBeDefined();
  });

  it("rejects malformed and impossible dates", () => {
    expect(errorFor({ ...valid, startDate: "01-12-2026" }).startDate).toBeDefined();
    expect(errorFor({ ...valid, startDate: "2026-02-30" }).startDate).toBeDefined();
  });

  it("rejects a missing body", () => {
    expect(recurringBillSchema.safeParse(null).success).toBe(false);
  });
});
