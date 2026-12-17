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
import API from "@/lib/axios";
import { Pencil, Trash2 } from "lucide-react";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import {
  AMOUNT_INPUT_HINT,
  MAX_AMOUNT,
  parseAmountInput,
} from "@/lib/money";
import { formatYmd } from "@/lib/localDate";
import type { ExpenseRow } from "@/lib/expenseColumns";
import { CategorySelect } from "@/components/CategorySelect";
import { EntryAmount, EntryTypeToggle } from "@/components/EntryType";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { legacyCategoryPlaceholder, normalizeCategoryFor } from "@/lib/categories";
import { ENTRY_TYPES, ENTRY_TYPE_LABELS, type EntryType } from "@/lib/entryType";

type Expense = ExpenseRow;

type EditForm = {
  type: EntryType;
  amount: string;
  category: string;
  description: string;
  expenseDate: string;
};

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<EntryType | "all">("all");
  const [editTarget, setEditTarget] = useState<Expense | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState<EditForm>({
    type: "expense",
    amount: "",
    category: "",
    description: "",
    expenseDate: "",
  });

  // State is only set in promise callbacks, so the effect below never sets it
  // synchronously; `loading` already starts as true.
  const loadExpenses = useCallback(
    () =>
      API.get("/api/expenses")
        .then((res) => {
          if (res.data?.success === false) throw new Error(res.data.error);
          setExpenses(res.data.expenses ?? []);
          setLoadFailed(false);
        })
        .catch((error) => {
          setLoadFailed(true);
          toast("Failed to load transactions", { description: getApiErrorMessage(error) });
        })
        .finally(() => setLoading(false)),
    [],
  );

  const fetchExpenses = () => {
    setLoading(true);
    loadExpenses();
  };

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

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
      toast("Failed to update", {
        description: AMOUNT_INPUT_HINT,
      });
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
      fetchExpenses();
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
      fetchExpenses();
    } catch (error) {
      toast("Failed to delete", { description: getApiErrorMessage(error) });
    } finally {
      setPending(false);
    }
  };

  const filtered = expenses.filter(
    (e) =>
      (typeFilter === "all" || e.type === typeFilter) &&
      (search === "" ||
        (e.category ?? "").toLowerCase().includes(search.toLowerCase()) ||
        (e.description ?? "").toLowerCase().includes(search.toLowerCase())),
  );

  return (
    <div className="dashboard-container font-mono">
      <nav className="navbar-root">
        <div className="logo">TrackWise</div>
        <div className="links">
          <Link href="/dashboard" className="link-items">
            Dashboard
          </Link>
          <Link href="/bills" className="link-items">
            Bills
          </Link>
          <Link href="/savings" className="link-items">
            Savings
          </Link>
          <button className="btn" onClick={() => signOut({ callbackUrl: "/" })}>
            Sign Out
          </button>
        </div>
      </nav>

      <div className="pb-10">
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle>All Transactions</CardTitle>
              <div className="flex w-full gap-2 sm:max-w-md">
                <Select
                  value={typeFilter}
                  onValueChange={(value) => setTypeFilter(value as EntryType | "all")}
                >
                  <SelectTrigger aria-label="Filter by type" className="w-32 shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    {ENTRY_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {ENTRY_TYPE_LABELS[type]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  placeholder="Search by category or description…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-2 sm:px-6">
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : loadFailed && expenses.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-10" role="alert">
                <p className="text-sm text-muted-foreground">
                  Couldn&apos;t load your transactions.
                </p>
                <Button variant="outline" onClick={fetchExpenses}>
                  Try again
                </Button>
              </div>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-10">
                {expenses.length > 0
                  ? "No transactions match your search or filter."
                  : "No transactions yet."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-25">Category</TableHead>
                      <TableHead className="min-w-20">Amount</TableHead>
                      <TableHead className="hidden sm:table-cell min-w-30">Description</TableHead>
                      <TableHead className="min-w-22.5">Date</TableHead>
                      <TableHead className="w-20" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((expense) => (
                      <TableRow key={expense.id}>
                        <TableCell className="font-medium">{expense.category}</TableCell>
                        <TableCell>
                          <EntryAmount type={expense.type} amount={expense.amount} />
                        </TableCell>
                        <TableCell className="hidden sm:table-cell text-muted-foreground">
                          {expense.description || "—"}
                        </TableCell>
                        <TableCell>{formatYmd(expense.expense_date)}</TableCell>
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
      </div>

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
    </div>
  );
}
