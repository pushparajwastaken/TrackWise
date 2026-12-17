import { z } from "zod";
import { EXPENSE_CATEGORIES } from "@/lib/categories";
import {
  MAX_AMOUNT,
  paiseToDecimalString,
  rupeeAmountSchema,
  toPaise,
} from "@/lib/money";

/** A monthly limit for one expense category. Output amount: exact decimal string. */
export const categoryBudgetSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES, { error: "Pick a spending category" }),
  amount: rupeeAmountSchema("Budget"),
});

// Either field may be sent on its own; at least one is required.
// Output: exact decimal strings ("5000.00") for users.budget / users.daily_budget.
export const budgetSchema = z
  .object({
    budget: rupeeAmountSchema("Budget").optional(),
    // 0 clears the daily limit; anything else follows the normal amount rules.
    dailyBudget: z
      .number("Daily budget must be a number")
      .min(0, "Daily budget cannot be negative")
      .max(MAX_AMOUNT, "Daily budget is too large")
      .transform((rupees, ctx) => {
        const paise = toPaise(rupees);
        if (paise === null) {
          ctx.addIssue({
            code: "custom",
            message: "Daily budget can have at most 2 decimal places",
          });
          return z.NEVER;
        }
        return paiseToDecimalString(paise);
      })
      .optional(),
  })
  .refine((d) => d.budget !== undefined || d.dailyBudget !== undefined, {
    message: "Provide budget or dailyBudget",
  });
