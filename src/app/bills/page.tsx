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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  PaymentHistoryDialog,
  RecordPaymentDialog,
} from "@/components/Bills/billPaymentDialogs";
import API from "@/lib/axios";
import { formatRupees, periodStatus, toCents } from "@/lib/billPayments";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import { formatYmd } from "@/lib/localDate";
import {
  BILL_FREQUENCIES,
  billStatus,
  today,
  type BillFrequency,
  type BillStatus,
} from "@/lib/billSchedule";
import { isAxiosError } from "axios";
import { Archive, ArchiveRestore, History, Pencil, Plus, Wallet } from "lucide-react";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type Bill = {
  id: string;
  name: string;
  category: string | null;
  amount: string;
  frequency: BillFrequency;
  start_date: string;
  next_due_date: string;
  is_active: boolean;
  /** Total paid so far towards the current period (next_due_date). */
  period_paid: string;
};

type BillForm = {
  name: string;
  category: string;
  amount: string;
  frequency: BillFrequency;
  startDate: string;
};

const EMPTY_FORM: BillForm = {
  name: "",
  category: "",
  amount: "",
  frequency: "monthly",
  startDate: "",
};

const FREQUENCY_LABEL: Record<BillFrequency, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

const STATUS_STYLE: Record<BillStatus, { label: string; className: string }> = {
  overdue: { label: "Overdue", className: "bg-red-100 text-red-800" },
  due_soon: { label: "Due soon", className: "bg-amber-100 text-amber-800" },
  upcoming: { label: "Upcoming", className: "bg-green-100 text-green-800" },
};

export default function BillsPage() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // null = dialog closed, "new" = adding, Bill = editing that bill
  const [editing, setEditing] = useState<Bill | "new" | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Bill | null>(null);
  const [payTarget, setPayTarget] = useState<Bill | null>(null);
  const [historyTarget, setHistoryTarget] = useState<Bill | null>(null);
  const [form, setFormState] = useState<BillForm>(EMPTY_FORM);
  const [showArchived, setShowArchived] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // One key per new bill: a retry after a lost reply reuses it, so the server
  // stores the bill once. Editing the form means a new bill, so a new key.
  const idempotencyKey = useRef<string | null>(null);

  const setForm = (next: BillForm) => {
    idempotencyKey.current = null;
    setFormState(next);
  };

  // Skeleton shows only on first load (initial state); refreshes keep the table visible.
  // State is only set in promise callbacks, never synchronously in the effect.
  const fetchBills = useCallback(
    () =>
      API.get("/api/bills?include=archived")
        .then((res) => {
          setBills(res.data.bills ?? []);
          setLoadFailed(false);
        })
        .catch((error) => {
          setLoadFailed(true);
          toast("Failed to load bills", { description: getApiErrorMessage(error) });
        })
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    fetchBills();
  }, [fetchBills]);

  const openAdd = () => {
    setForm({ ...EMPTY_FORM, startDate: today() });
    setEditing("new");
  };

  const openEdit = (bill: Bill) => {
    setForm({
      name: bill.name,
      category: bill.category ?? "",
      amount: String(Number(bill.amount)),
      frequency: bill.frequency,
      startDate: bill.start_date,
    });
    setEditing(bill);
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editing || saving) return;
    const payload = {
      name: form.name,
      category: form.category || undefined,
      amount: Number(form.amount),
      frequency: form.frequency,
      startDate: form.startDate,
    };
    setSaving(true);
    try {
      if (editing === "new") {
        idempotencyKey.current ??= crypto.randomUUID();
        await API.post("/api/bills", payload, {
          headers: { "Idempotency-Key": idempotencyKey.current },
        });
        toast("Bill added");
      } else {
        await API.patch(`/api/bills/${editing.id}`, payload);
        toast("Bill updated");
      }
      setEditing(null);
      fetchBills();
    } catch (error) {
      // 4xx = rejected outright, so the key is done; keep it for network/5xx retries.
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) {
        idempotencyKey.current = null;
      }
      toast("Failed to save bill", { description: getApiErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!archiveTarget) return;
    try {
      await API.delete(`/api/bills/${archiveTarget.id}`);
      toast("Bill archived");
      setArchiveTarget(null);
      fetchBills();
    } catch (error) {
      toast("Failed to archive bill", { description: getApiErrorMessage(error) });
    }
  };

  const handleRestore = async (bill: Bill) => {
    try {
      await API.post(`/api/bills/${bill.id}/restore`);
      toast("Bill restored", { description: bill.name });
      fetchBills();
    } catch (error) {
      toast("Failed to restore bill", { description: getApiErrorMessage(error) });
    }
  };

  const todayDate = today();
  const visibleBills = bills.filter((bill) => bill.is_active !== showArchived);

  return (
    <div className="dashboard-container font-mono min-h-screen">
      <nav className="navbar-root">
        <div className="logo">TrackWise</div>
        <div className="links">
          <Link href="/dashboard" className="link-items">
            Dashboard
          </Link>
          <Link href="/expenses" className="link-items">
            Transactions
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
              <CardTitle>{showArchived ? "Archived Bills" : "Recurring Bills"}</CardTitle>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setShowArchived(!showArchived)}>
                  {showArchived ? "Show active" : "Show archived"}
                </Button>
                <Button onClick={openAdd}>
                  <Plus className="h-4 w-4" /> Add Bill
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-2 sm:px-6">
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : loadFailed && bills.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-10" role="alert">
                <p className="text-sm text-muted-foreground">Couldn&apos;t load your bills.</p>
                <Button variant="outline" onClick={fetchBills}>
                  Try again
                </Button>
              </div>
            ) : visibleBills.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-10">
                {showArchived ? "No archived bills." : "No recurring bills yet."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-20 md:min-w-30">Name</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead className="hidden md:table-cell">Frequency</TableHead>
                      <TableHead>Next due</TableHead>
                      <TableHead className="hidden md:table-cell">Status</TableHead>
                      <TableHead className="hidden w-20 md:table-cell" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleBills.map((bill) => {
                      const status = STATUS_STYLE[billStatus(bill.next_due_date, todayDate)];
                      const paidCents = toCents(bill.period_paid);
                      const isPartial =
                        periodStatus(paidCents, toCents(bill.amount)) === "partial";
                      // Both can apply: a part-paid bill can still be overdue.
                      const statusBadge = (
                        <>
                          <span
                            className={`rounded px-2 py-0.5 text-xs font-medium ${
                              bill.is_active ? status.className : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {bill.is_active ? status.label : "Archived"}
                          </span>
                          {isPartial && (
                            <span className="mt-1 block text-xs text-muted-foreground">
                              Partially paid
                            </span>
                          )}
                        </>
                      );
                      const actions = (
                        <div className="flex items-center gap-2 justify-end">
                          {bill.is_active && (
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              onClick={() => setPayTarget(bill)}
                              aria-label={`Record payment for ${bill.name}`}
                            >
                              <Wallet className="h-4 w-4" />
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-8 w-8"
                            onClick={() => setHistoryTarget(bill)}
                            aria-label={`Payment history for ${bill.name}`}
                          >
                            <History className="h-4 w-4" />
                          </Button>
                          {bill.is_active ? (
                            <>
                              <Button
                                size="icon"
                                variant="outline"
                                className="h-8 w-8"
                                onClick={() => openEdit(bill)}
                                aria-label={`Edit ${bill.name}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="outline"
                                className="h-8 w-8"
                                onClick={() => setArchiveTarget(bill)}
                                aria-label={`Archive ${bill.name}`}
                              >
                                <Archive className="h-4 w-4" />
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              onClick={() => handleRestore(bill)}
                              aria-label={`Restore ${bill.name}`}
                            >
                              <ArchiveRestore className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      );
                      return (
                        <Fragment key={bill.id}>
                          <TableRow className="border-b-0 md:border-b">
                            <TableCell className="font-medium wrap-anywhere whitespace-normal">
                              {bill.name}
                              {bill.category && (
                                <span className="block text-xs text-muted-foreground">
                                  {bill.category}
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              {formatRupees(toCents(bill.amount))}
                              {isPartial && (
                                <span className="block text-xs text-muted-foreground">
                                  {formatRupees(paidCents)} paid
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="hidden md:table-cell">
                              {FREQUENCY_LABEL[bill.frequency]}
                            </TableCell>
                            <TableCell>{formatYmd(bill.next_due_date)}</TableCell>
                            <TableCell className="hidden md:table-cell">{statusBadge}</TableCell>
                            <TableCell className="hidden md:table-cell">{actions}</TableCell>
                          </TableRow>
                          {/* Narrow screens: a second row, so no button is off-screen. */}
                          <TableRow className="md:hidden">
                            <TableCell colSpan={3} className="pt-0">
                              <div className="flex items-center justify-between gap-2">
                                <div>{statusBadge}</div>
                                {actions}
                              </div>
                            </TableCell>
                          </TableRow>
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add Bill" : "Edit Bill"}</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={handleSave}>
            <div className="grid gap-1">
              <Label htmlFor="bill-name">Name</Label>
              <Input
                id="bill-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="bill-amount">Amount (₹)</Label>
              <Input
                id="bill-amount"
                type="number"
                min="0"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="bill-category">Category (optional)</Label>
              <Input
                id="bill-category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="bill-frequency">Frequency</Label>
              <Select
                value={form.frequency}
                onValueChange={(value) =>
                  setForm({ ...form, frequency: value as BillFrequency })
                }
              >
                <SelectTrigger id="bill-frequency" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BILL_FREQUENCIES.map((f) => (
                    <SelectItem key={f} value={f}>
                      {FREQUENCY_LABEL[f]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="bill-start">First due date</Label>
              <Input
                id="bill-start"
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : editing === "new" ? "Add Bill" : "Save Changes"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {payTarget && (
        <RecordPaymentDialog
          key={payTarget.id}
          bill={payTarget}
          onClose={() => setPayTarget(null)}
          onRecorded={() => {
            setPayTarget(null);
            fetchBills();
          }}
        />
      )}

      {historyTarget && (
        <PaymentHistoryDialog
          key={historyTarget.id}
          billId={historyTarget.id}
          billName={historyTarget.name}
          onClose={() => setHistoryTarget(null)}
        />
      )}

      <AlertDialog
        open={!!archiveTarget}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {archiveTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It moves to your archived bills, where you can see its payments or restore it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleArchive}>Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
