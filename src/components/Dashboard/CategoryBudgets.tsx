"use client";
import { CategorySelect } from "@/components/CategorySelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import API from "@/lib/axios";
import { EXPENSE_CATEGORIES } from "@/lib/categories";
import { computeBudgetProgress } from "@/lib/dailyBudget";
import { AMOUNT_INPUT_HINT, MAX_AMOUNT, formatINR, parseAmountInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Pencil, Plus, Target } from "lucide-react";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

/** Exact 2-decimal strings; spent is this month's (IST) spending in the category. */
type CategoryBudget = { category: string; amount: string; spent: string };

type Form = { category: string; amount: string; isNew: boolean };

type Props = {
  /** Changes whenever transactions may have changed, to reload what was spent. */
  version: number;
};

export const CategoryBudgets = ({ version }: Props) => {
  const categoryId = useId();
  const amountId = useId();
  const [budgets, setBudgets] = useState<CategoryBudget[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(
    () =>
      API.get("/api/category-budgets")
        .then((res) => {
          setBudgets(res.data.budgets ?? []);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );

  useEffect(() => {
    load();
  }, [load, version]);

  /** Runs one change, then closes the form and reloads. */
  const submit = async (change: () => Promise<unknown>, done: string) => {
    if (pending) return;
    setPending(true);
    try {
      await change();
      toast(done);
      setForm(null);
      load();
    } catch (error) {
      toast("Failed to update category budget", { description: getApiErrorMessage(error) });
    } finally {
      setPending(false);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const amount = parseAmountInput(form.amount);
    if (!form.category || amount === null) {
      toast("Failed to update category budget", {
        description: form.category ? AMOUNT_INPUT_HINT : "Pick a category",
      });
      return;
    }
    submit(
      () => API.put("/api/category-budgets", { category: form.category, amount }),
      "Category budget saved",
    );
  };

  const remove = (category: string) =>
    submit(
      () => API.delete("/api/category-budgets", { params: { category } }),
      "Category budget removed",
    );

  const used = (budgets ?? []).map((b) => b.category);

  const formFields = form && (
    <form onSubmit={save} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      {form.isNew && (
        <div className="grid flex-1 gap-1">
          <Label htmlFor={categoryId}>Category</Label>
          <CategorySelect
            type="expense"
            id={categoryId}
            value={form.category}
            exclude={used}
            onChange={(category) => setForm({ ...form, category })}
          />
        </div>
      )}
      <div className="grid flex-1 gap-1">
        <Label htmlFor={amountId}>
          {form.isNew ? "Monthly limit (₹)" : `${form.category}: monthly limit (₹)`}
        </Label>
        <Input
          id={amountId}
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          max={MAX_AMOUNT}
          value={form.amount}
          onChange={(e) => setForm({ ...form, amount: e.target.value })}
          placeholder="e.g. 5000"
          autoFocus={!form.isNew}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        {!form.isNew && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={pending}
            onClick={() => remove(form.category)}
          >
            Remove
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={() => setForm(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Target className="h-4 w-4" />
            Category Budgets
          </CardTitle>
          {budgets && !failed && !form && used.length < EXPENSE_CATEGORIES.length && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setForm({ category: "", amount: "", isNew: true })}
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {failed ? (
          <div className="flex items-center justify-between gap-2" role="alert">
            <p className="text-sm text-muted-foreground">Couldn&apos;t load your category budgets.</p>
            <Button variant="outline" size="sm" onClick={load}>
              Try again
            </Button>
          </div>
        ) : !budgets ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <div className="space-y-4">
            {form?.isNew && formFields}
            {budgets.length === 0 && !form && (
              <p className="text-sm text-muted-foreground">
                No category budgets yet. Add one to limit what you spend on, say, food each month.
              </p>
            )}
            {budgets.length > 0 && (
              <ul className="grid gap-x-8 gap-y-4 md:grid-cols-2">
                {budgets.map((b) => {
                  if (form && !form.isNew && form.category === b.category) {
                    return (
                      <li key={b.category} className="md:col-span-2">
                        {formFields}
                      </li>
                    );
                  }
                  const progress = computeBudgetProgress(b.amount, b.spent);
                  return (
                    <li key={b.category} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{b.category}</span>
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "text-sm font-medium",
                              progress.isOver && "text-destructive",
                            )}
                          >
                            {progress.isOver
                              ? `${formatINR(-progress.remaining)} over`
                              : `${formatINR(progress.remaining)} left`}
                          </span>
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-8 w-8"
                            aria-label={`Edit ${b.category} budget`}
                            onClick={() =>
                              setForm({
                                category: b.category,
                                amount: String(progress.budget),
                                isNew: false,
                              })
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <Progress
                        value={Math.min(progress.utilization ?? 0, 100)}
                        aria-label={`${b.category} budget used`}
                        className={cn(
                          "h-2",
                          progress.isOver &&
                            "[&>[data-slot=progress-indicator]]:bg-destructive",
                        )}
                      />
                      <p className="text-xs text-muted-foreground">
                        {formatINR(progress.spent)} of {formatINR(progress.budget)} this month
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
