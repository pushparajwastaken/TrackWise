// Budget progress calculation shared by the monthly and daily budget cards.

export type BudgetProgress = {
  budget: number;
  spent: number;
  /** budget - spent; negative when over budget. */
  remaining: number;
  /** spent / budget * 100 (1 decimal), or null when no budget is set (budget <= 0). */
  utilization: number | null;
  isSet: boolean;
  isOver: boolean;
};

/** Round to 2 decimal places to avoid floating-point noise in display. */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toAmount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Accepts numbers or the numeric strings node-pg returns for NUMERIC columns.
 * Invalid input is treated as 0.
 */
export function computeBudgetProgress(
  budgetInput: unknown,
  spentInput: unknown,
): BudgetProgress {
  const budget = roundMoney(Math.max(0, toAmount(budgetInput)));
  const spent = roundMoney(Math.max(0, toAmount(spentInput)));
  const isSet = budget > 0;

  return {
    budget,
    spent,
    remaining: roundMoney(budget - spent),
    utilization: isSet ? Math.round((spent / budget) * 1000) / 10 : null,
    isSet,
    isOver: isSet && spent > budget,
  };
}
