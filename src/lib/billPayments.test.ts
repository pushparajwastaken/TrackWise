import { describe, expect, it } from "vitest";
import { evaluatePayment, formatRupees, periodStatus, toCents } from "./billPayments";

describe("toCents / formatRupees", () => {
  it("converts numeric strings and numbers without float drift", () => {
    expect(toCents("15000.00")).toBe(1500000);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(19.99)).toBe(1999);
  });

  it("formats paise as rupees", () => {
    expect(formatRupees(1500050)).toBe("₹15,000.50");
  });
});

describe("periodStatus", () => {
  it("is unpaid, partial or paid", () => {
    expect(periodStatus(0, 1000)).toBe("unpaid");
    expect(periodStatus(400, 1000)).toBe("partial");
    expect(periodStatus(1000, 1000)).toBe("paid");
    expect(periodStatus(1200, 1000)).toBe("paid");
  });
});

describe("evaluatePayment", () => {
  it("marks an exact full payment as paid", () => {
    expect(evaluatePayment(1000, 0, 1000)).toEqual({ ok: true, status: "paid", remainingCents: 0 });
  });

  it("marks a smaller payment as partial", () => {
    expect(evaluatePayment(1000, 0, 400)).toEqual({
      ok: true,
      status: "partial",
      remainingCents: 600,
    });
  });

  it("completes the period when a later payment covers the rest", () => {
    expect(evaluatePayment(1000, 400, 600)).toMatchObject({ ok: true, status: "paid" });
  });

  it("rejects overpaying, naming the remaining amount", () => {
    expect(evaluatePayment(1000, 400, 601)).toEqual({
      ok: false,
      error: "Payment exceeds the ₹6.00 remaining for this period",
    });
  });
});
