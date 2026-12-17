"use client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DashboardData } from "@/app/dashboard/page";
import API from "@/lib/axios";
import { Pencil, Receipt, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import {
  AMOUNT_INPUT_HINT,
  MAX_AMOUNT,
  parseAmountInput,
} from "@/lib/money";
import { formatYmd } from "@/lib/localDate";
import { CategorySelect } from "@/components/CategorySelect";
import { EntryAmount, EntryTypeToggle } from "@/components/EntryType";
import { legacyCategoryPlaceholder, normalizeCategoryFor } from "@/lib/categories";
import type { EntryType } from "@/lib/entryType";

type Expense = DashboardData["lastExpenses"][number];

type Props = {
  data: DashboardData | null;
  loading: boolean;
  onRefresh: () => void;
};

export const Expenses = ({ data, loading, onRefresh }: Props) => {
  const [editTarget, setEditTarget] = useState<Expense | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    type: "expense" as EntryType,
    amount: "",
    category: "",
    description: "",
    expenseDate: "",
  });

  const openEdit = (expense: Expense) => {
    setEditTarget(expense);
    setForm({
      type: expense.type,
      amount: expense.amount,
      // A legacy free-text category is not silently rewritten: the select starts
      // empty (placeholder shows the old value) and the user must pick one.
      category: normalizeCategoryFor(expense.type, expense.category) ?? "",
      description: expense.description ?? "",
      expenseDate: expense.expense_date,
    });
  };

  const handleEdit = async () => {
    if (!editTarget || pending) return;
    const amount = parseAmountInput(form.amount);
    if (amount === null) {
      toast("Failed to update", { description: AMOUNT_INPUT_HINT });
      return;
    }
    if (!form.category) {
      toast("Failed to update", { description: "Please select a category" });
      return;
    }
    setPending(true);
    try {
      await API.patch(`/api/expenses/${editTarget.id}`, {
        type: form.type,
        amount,
        category: form.category,
        description: form.description,
        expenseDate: form.expenseDate,
      });
      toast("Transaction updated");
      setEditTarget(null);
      onRefresh();
    } catch (error) {
      toast("Failed to update", { description: getApiErrorMessage(error) });
    } finally {
      setPending(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId || pending) return;
    setPending(true);
    try {
      await API.delete(`/api/expenses/${deleteId}`);
      toast("Transaction deleted");
      setDeleteId(null);
      onRefresh();
    } catch (error) {
      toast("Failed to delete", { description: getApiErrorMessage(error) });
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Card className="flex-1">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <Receipt className="h-4 w-4" />
              Recent Transactions
            </CardTitle>
            <Link
              href="/expenses"
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              View All →
            </Link>
          </div>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : !data?.lastExpenses?.length ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              No transactions yet
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead className="hidden sm:table-cell">Date</TableHead>
                    <TableHead className="w-20" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.lastExpenses.map((expense) => (
                    <TableRow key={expense.id}>
                      <TableCell className="font-medium">{expense.category}</TableCell>
                      <TableCell>
                        <EntryAmount type={expense.type} amount={expense.amount} />
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        {formatYmd(expense.expense_date)}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2 justify-end">
                          <Button
                            size="icon"
                            variant="outline"
                            onClick={() => openEdit(expense)}
                            aria-label="Edit transaction"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="destructive"
                            onClick={() => setDeleteId(expense.id)}
                            aria-label="Delete transaction"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={!!editTarget}
        onOpenChange={(open) => !open && setEditTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Transaction</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <EntryTypeToggle
              value={form.type}
              // A category the other list does not have is cleared, never guessed;
              // switching back to the saved type restores the saved category.
              onChange={(type) =>
                setForm((f) => ({
                  ...f,
                  type,
                  category:
                    normalizeCategoryFor(type, f.category) ??
                    (type === editTarget?.type
                      ? normalizeCategoryFor(type, editTarget.category)
                      : null) ??
                    "",
                }))
              }
            />
            <div className="grid gap-1">
              <Label>Amount (₹)</Label>
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={MAX_AMOUNT}
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="edit-category">Category</Label>
              <CategorySelect
                type={form.type}
                id="edit-category"
                value={form.category}
                // Ignore "" from Radix's hidden native select: it is not a user pick.
                onChange={(category) =>
                  category && setForm((f) => ({ ...f, category }))
                }
                placeholder={legacyCategoryPlaceholder(editTarget?.category, form.type)}
              />
            </div>
            <div className="grid gap-1">
              <Label>Description</Label>
              <Input
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </div>
            <div className="grid gap-1">
              <Label>Date</Label>
              <Input
                type="date"
                min="1900-01-01"
                max="2100-12-31"
                value={form.expenseDate}
                onChange={(e) =>
                  setForm({ ...form, expenseDate: e.target.value })
                }
              />
            </div>
            <Button onClick={handleEdit} disabled={pending} aria-busy={pending}>
              {pending ? "Saving…" : "Save Changes"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this transaction?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={pending}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
