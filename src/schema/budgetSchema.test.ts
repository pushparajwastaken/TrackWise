import { describe, expect, it } from "vitest";
import { budgetSchema } from "./budgetSchema";

describe("budgetSchema", () => {
  it("still accepts the existing monthly-only payload", () => {
    expect(budgetSchema.safeParse({ budget: 5000 }).success).toBe(true);
  });

  it("accepts a daily-only payload, including 0 to clear the limit", () => {
    expect(budgetSchema.parse({ dailyBudget: 300.5 })).toEqual({ dailyBudget: "300.50" });
    expect(budgetSchema.parse({ dailyBudget: 0 })).toEqual({ dailyBudget: "0.00" });
  });

  it("explains what is wrong with a daily budget", () => {
    const message = (dailyBudget: unknown) =>
      budgetSchema.safeParse({ dailyBudget }).error?.issues[0].message;
    expect(message(-1)).toBe("Daily budget cannot be negative");
    expect(message(1.005)).toBe("Daily budget can have at most 2 decimal places");
  });

  it("requires at least one field", () => {
    expect(budgetSchema.safeParse({}).success).toBe(false);
  });

  it.each([
    [{ budget: 0 }],
    [{ budget: -1 }],
    [{ dailyBudget: -1 }],
    [{ dailyBudget: 10_000_001 }],
    [{ dailyBudget: "300" }],
    [{ dailyBudget: Number.NaN }],
    [{ dailyBudget: Number.POSITIVE_INFINITY }],
  ])("rejects %j", (payload) => {
    expect(budgetSchema.safeParse(payload).success).toBe(false);
  });
});
