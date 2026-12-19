"use client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import API from "@/lib/axios";
import { isAxiosError } from "axios";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import {
  AMOUNT_INPUT_HINT,
  MAX_AMOUNT,
  formatINR,
  parseAmountInput,
} from "@/lib/money";
import { todayLocal } from "@/lib/localDate";
import { CategorySelect } from "@/components/CategorySelect";
import { ImportLink } from "@/components/Dashboard/ImportLink";
import { EntryTypeToggle } from "@/components/EntryType";
import { normalizeCategoryFor } from "@/lib/categories";
import { suggestCategoryFor } from "@/lib/categorySuggest";
import type { EntryType } from "@/lib/entryType";
import { Plus, PlusCircle } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

export const AddExpense = ({ onRefresh }: { onRefresh: () => void }) => {
  const [expense, setExpense] = useState({
    type: "expense" as EntryType,
    amount: "",
    category: "",
    description: "",
    expenseDate: todayLocal(),
  });
  const [pending, setPending] = useState(false);
  // Who set the category: a suggestion from the description may be replaced as
  // the user keeps typing; a category the user picked is never overridden.
  const [categorySource, setCategorySource] = useState<
    "suggested" | "user" | null
  >(null);
  // One key per expense being added: a retry after a failed/timed-out request
  // reuses it so the server inserts at most once. Cleared after success.
  const idempotencyKey = useRef<string | null>(null);
  const categoryTrigger = useRef<HTMLButtonElement>(null);
  const [categoryMissing, setCategoryMissing] = useState(false);

  // Editing the form means a different expense: never replay an old key for it.
  const updateExpense = (patch: Partial<typeof expense>) => {
    idempotencyKey.current = null;
    setExpense((prev) => ({ ...prev, ...patch }));
  };

  const isIncome = expense.type === "income";

  const onTypeChange = (type: EntryType) => {
    // Keep the user's pick only if the other list has it too; otherwise fall
    // back to what the description suggests for the new type.
    const kept =
      categorySource === "user" ? normalizeCategoryFor(type, expense.category) : null;
    const suggested = kept ? null : suggestCategoryFor(type, expense.description);
    setCategorySource(kept ? "user" : suggested ? "suggested" : null);
    setCategoryMissing(false);
    updateExpense({ type, category: kept ?? suggested ?? "" });
  };

  const onCategoryChange = (category: string) => {
    // Radix can report "" from its hidden native select (autofill/form reset);
    // that is not the user choosing a category.
    if (!category) return;
    setCategorySource("user");
    setCategoryMissing(false);
    updateExpense({ category });
  };

  // Radix only calls onChange when the value differs, so confirming the
  // suggested category by re-picking it is invisible there. Treat opening the
  // list and closing it with a category set as the user's choice; the worst
  // case is that suggestions simply stop updating.
  const onCategoryOpenChange = (open: boolean) => {
    if (!open && expense.category) setCategorySource("user");
  };

  const onDescriptionChange = (description: string) => {
    if (categorySource === "user") {
      updateExpense({ description });
      return;
    }
    // Unsure → clear an earlier suggestion rather than keep a stale one.
    const suggested = suggestCategoryFor(expense.type, description);
    setCategorySource(suggested ? "suggested" : null);
    if (suggested) setCategoryMissing(false);
    updateExpense({ description, category: suggested ?? "" });
  };

  const onAdd = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const failed = isIncome ? "Unable to add income" : "Unable to add expense";
    const amount = parseAmountInput(expense.amount);
    if (amount === null) {
      toast(failed, { description: AMOUNT_INPUT_HINT });
      return;
    }
    if (!expense.category) {
      setCategoryMissing(true);
      categoryTrigger.current?.focus();
      toast(failed, { description: "Please select a category" });
      return;
    }
    setPending(true);
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      await API.post(
        "/api/expenses",
        {
          type: expense.type,
          amount,
          category: expense.category,
          description: expense.description,
          expenseDate: expense.expenseDate,
        },
        { headers: { "Idempotency-Key": idempotencyKey.current } },
      );
      idempotencyKey.current = null;
      toast(isIncome ? "Income Added" : "Expense Added", {
        description: `${formatINR(amount)} added to ${expense.category}`,
      });
      setCategorySource(null);
      setCategoryMissing(false);
      setExpense({
        type: "expense",
        amount: "",
        category: "",
        description: "",
        expenseDate: todayLocal(),
      });
      onRefresh();
    } catch (error) {
      // 4xx = the server rejected this request outright; a retry must not reuse
      // the key (e.g. a 409 would repeat forever). Keep it for network/5xx retries.
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) {
        idempotencyKey.current = null;
      }
      toast(failed, {
        description: getApiErrorMessage(error),
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <Card className="w-full lg:max-w-sm shrink-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PlusCircle className="h-5 w-5" />
          Add Transaction
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form id="add-expense-form" onSubmit={onAdd}>
          <div className="flex flex-col gap-4">
            <EntryTypeToggle value={expense.type} onChange={onTypeChange} />
            <div className="grid gap-2">
              <Label htmlFor="amount">Amount</Label>
              <Input
                id="amount"
                value={expense.amount}
                onChange={(e) =>
                  updateExpense({ amount: e.target.value })
                }
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={MAX_AMOUNT}
                placeholder="5000"
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="category">Category</Label>
              <CategorySelect
                type={expense.type}
                id="category"
                value={expense.category}
                onChange={onCategoryChange}
                onOpenChange={onCategoryOpenChange}
                triggerRef={categoryTrigger}
                invalid={categoryMissing}
                aria-describedby="category-hint"
              />
              {/* Always rendered so screen readers announce the suggestion. */}
              <p
                id="category-hint"
                aria-live="polite"
                className="text-xs text-muted-foreground min-h-4"
              >
                {/* Names the category so each new suggestion is announced. */}
                {categorySource === "suggested" && expense.category
                  ? `Suggested category: ${expense.category}. Change it if it's wrong.`
                  : categoryMissing
                    ? "Please select a category."
                    : ""}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="description">Description</Label>
              <Input
                id="description"
                value={expense.description}
                onChange={(e) => onDescriptionChange(e.target.value)}
                type="text"
                placeholder="Optional"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="expenseDate">Date</Label>
              <Input
                id="expenseDate"
                value={expense.expenseDate}
                onChange={(e) =>
                  updateExpense({ expenseDate: e.target.value })
                }
                type="date"
                min="1900-01-01"
                max="2100-12-31"
                // Default is "today in IST": a prerendered/cached page may hold an
                // older day; React keeps the client value, so silence that diff.
                suppressHydrationWarning
                required
              />
            </div>
          </div>
        </form>
      </CardContent>
      <CardFooter className="flex-col gap-2">
        <Button
          form="add-expense-form"
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className="w-full flex items-center justify-center gap-2"
        >
          <Plus className="h-4 w-4" />
          {pending ? "Saving…" : isIncome ? "Add Income" : "Add Expense"}
        </Button>
        <ImportLink />
      </CardFooter>
    </Card>
  );
};
