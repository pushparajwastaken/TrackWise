"use client";
import { CategorySelect } from "@/components/CategorySelect";
import { EntryTypeToggle } from "@/components/EntryType";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import API from "@/lib/axios";
import { normalizeCategoryFor } from "@/lib/categories";
import { suggestCategoryFor } from "@/lib/categorySuggest";
import type { EntryType } from "@/lib/entryType";
import { formatYmd, todayLocal } from "@/lib/localDate";
import { AMOUNT_INPUT_HINT, MAX_AMOUNT, formatINR, parseAmountInput } from "@/lib/money";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

/** One row of GET /api/imports. */
export type PendingImport = {
  id: string;
  type: EntryType;
  amount: string;
  merchant: string | null;
  category: string | null;
  /** YYYY-MM-DD, or null when the message had no date. */
  expense_date: string | null;
  account_last4: string | null;
  raw_text: string;
  /** An existing transaction of the same type and amount within a day. */
  similar: { description: string | null; category: string; expense_date: string } | null;
};

type Props = {
  item: PendingImport;
  /** Called once the message has been added or ignored. */
  onDone: () => void;
};

/** One message: what was read from it, for the user to correct, add or ignore. */
export const ReviewCard = ({ item, onDone }: Props) => {
  const id = useId();
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    type: item.type,
    amount: item.amount,
    category: item.category ?? "",
    description: item.merchant ?? "",
    expenseDate: item.expense_date ?? todayLocal(),
  });

  const decide = async (request: () => Promise<unknown>, done: string, failed: string) => {
    if (pending) return;
    setPending(true);
    try {
      await request();
      toast(done);
      onDone();
    } catch (error) {
      toast(failed, { description: getApiErrorMessage(error) });
      setPending(false);
    }
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    const amount = parseAmountInput(form.amount);
    if (amount === null || !form.category) {
      toast("Couldn't add this transaction", {
        description: form.category ? AMOUNT_INPUT_HINT : "Please select a category",
      });
      return;
    }
    decide(
      () => API.post(`/api/imports/${item.id}`, { ...form, amount }),
      `${formatINR(amount)} added to ${form.category}`,
      "Couldn't add this transaction",
    );
  };

  const ignore = () =>
    decide(() => API.delete(`/api/imports/${item.id}`), "Message ignored", "Couldn't ignore this message");

  return (
    <Card>
      <CardContent>
        <form onSubmit={add} className="grid gap-4">
          <p className="rounded-md bg-muted p-3 text-sm wrap-anywhere whitespace-pre-wrap">
            {item.raw_text}
          </p>
          {item.similar && (
            <p className="rounded-md bg-amber-100 p-3 text-sm text-amber-900" role="note">
              Possible duplicate: you already have {formatINR(item.amount)} in{" "}
              {item.similar.category} on {formatYmd(item.similar.expense_date)}
              {item.similar.description && ` (${item.similar.description})`}.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <EntryTypeToggle
                value={form.type}
                onChange={(type) =>
                  setForm({
                    ...form,
                    type,
                    category:
                      normalizeCategoryFor(type, form.category) ??
                      suggestCategoryFor(type, form.description) ??
                      "",
                  })
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`${id}-amount`}>Amount (₹)</Label>
              <Input
                id={`${id}-amount`}
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={MAX_AMOUNT}
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`${id}-category`}>Category</Label>
              <CategorySelect
                type={form.type}
                id={`${id}-category`}
                value={form.category}
                // Ignore "" from Radix's hidden native select: it is not a user pick.
                onChange={(category) => category && setForm((f) => ({ ...f, category }))}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`${id}-description`}>Description</Label>
              <Input
                id={`${id}-description`}
                value={form.description}
                maxLength={500}
                placeholder="Optional"
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`${id}-date`}>Date</Label>
              <Input
                id={`${id}-date`}
                type="date"
                min="1900-01-01"
                max="2100-12-31"
                required
                value={form.expenseDate}
                onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
              />
              {!item.expense_date && (
                <p className="text-xs text-muted-foreground">
                  The message has no date, so this is today. Change it if needed.
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {item.account_last4 && `Account ending ${item.account_last4}`}
            </span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={pending} onClick={ignore}>
                Ignore
              </Button>
              <Button type="submit" disabled={pending} aria-busy={pending}>
                {pending ? "Saving…" : "Add transaction"}
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};
