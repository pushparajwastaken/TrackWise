import { describe, expect, it } from "vitest";
import { computeBudgetProgress, roundMoney } from "./dailyBudget";

describe("computeBudgetProgress", () => {
  it("handles a day with no expenses", () => {
    expect(computeBudgetProgress(500, 0)).toEqual({
      budget: 500,
      spent: 0,
      remaining: 500,
      utilization: 0,
      isSet: true,
      isOver: false,
    });
  });

  it("computes remaining and utilization under budget", () => {
    const p = computeBudgetProgress(500, 125);
    expect(p.remaining).toBe(375);
    expect(p.utilization).toBe(25);
    expect(p.isOver).toBe(false);
  });

  it("is not over when spending exactly the budget", () => {
    const p = computeBudgetProgress(500, 500);
    expect(p.remaining).toBe(0);
    expect(p.utilization).toBe(100);
    expect(p.isOver).toBe(false);
  });

  it("goes negative and flags over budget", () => {
    const p = computeBudgetProgress(500, 650.5);
    expect(p.remaining).toBe(-150.5);
    expect(p.utilization).toBe(130.1);
    expect(p.isOver).toBe(true);
  });

  it("treats 0 as no budget set", () => {
    const p = computeBudgetProgress(0, 200);
    expect(p.isSet).toBe(false);
    expect(p.utilization).toBeNull();
    expect(p.isOver).toBe(false);
    expect(p.remaining).toBe(-200);
  });

  it("accepts NUMERIC strings from node-pg without float noise", () => {
    const p = computeBudgetProgress("100.00", "33.30");
    expect(p.spent).toBe(33.3);
    expect(p.remaining).toBe(66.7);
    expect(p.utilization).toBe(33.3);
  });

  it("rounds float sums to 2 decimals", () => {
    expect(computeBudgetProgress(1, 0.1 + 0.2).remaining).toBe(0.7);
  });

  it("treats invalid or negative input as 0", () => {
    const p = computeBudgetProgress("abc", -5);
    expect(p.budget).toBe(0);
    expect(p.spent).toBe(0);
    expect(p.isSet).toBe(false);
  });
});

describe("roundMoney", () => {
  it("rounds half up at 2 decimals", () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(2.344)).toBe(2.34);
  });
});
