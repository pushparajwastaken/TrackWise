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
import { Archive, History, Pencil, Plus, Wallet } from "lucide-react";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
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
  const [form, setForm] = useState<BillForm>(EMPTY_FORM);

  // Skeleton shows only on first load (initial state); refreshes keep the table visible.
  // State is only set in promise callbacks, never synchronously in the effect.
  const fetchBills = useCallback(
    () =>
      API.get("/api/bills")
        .then((res) => setBills(res.data.bills ?? []))
        .catch((error) =>
          toast("Failed to load bills", { description: getApiErrorMessage(error) }),
        )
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

  const handleSave = async () => {
    if (!editing) return;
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
        await API.post("/api/bills", payload);
        toast("Bill added");
      } else {
        await API.patch(`/api/bills/${editing.id}`, payload);
        toast("Bill updated");
      }
      setEditing(null);
      fetchBills();
    } catch (error) {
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

  const todayDate = today();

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
              <CardTitle>Recurring Bills</CardTitle>
              <Button onClick={openAdd}>
                <Plus className="h-4 w-4" /> Add Bill
              </Button>
            </div>
          </CardHeader>
          <CardContent className="px-2 sm:px-6">
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : bills.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-10">
                No recurring bills yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-30">Name</TableHead>
                      <TableHead className="min-w-20">Amount</TableHead>
                      <TableHead className="hidden sm:table-cell">Frequency</TableHead>
                      <TableHead className="min-w-22.5">Next due</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-20" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bills.map((bill) => {
                      const status = STATUS_STYLE[billStatus(bill.next_due_date, todayDate)];
                      const paidCents = toCents(bill.period_paid);
                      const isPartial =
                        periodStatus(paidCents, toCents(bill.amount)) === "partial";
                      return (
                        <TableRow key={bill.id}>
                          <TableCell className="font-medium">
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
                          <TableCell className="hidden sm:table-cell">
                            {FREQUENCY_LABEL[bill.frequency]}
                          </TableCell>
                          <TableCell>{formatYmd(bill.next_due_date)}</TableCell>
                          <TableCell>
                            <span
                              className={`rounded px-2 py-0.5 text-xs font-medium ${status.className}`}
                            >
                              {isPartial ? "Partially paid" : status.label}
                            </span>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2 justify-end">
                              <Button
                                size="icon"
                                variant="outline"
                                className="h-8 w-8"
                                onClick={() => setPayTarget(bill)}
                                aria-label={`Record payment for ${bill.name}`}
                              >
                                <Wallet className="h-4 w-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="outline"
                                className="h-8 w-8"
                                onClick={() => setHistoryTarget(bill)}
                                aria-label={`Payment history for ${bill.name}`}
                              >
                                <History className="h-4 w-4" />
                              </Button>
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
                            </div>
                          </TableCell>
                        </TableRow>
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
          <div className="grid gap-4">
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
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Saving…" : editing === "new" ? "Add Bill" : "Save Changes"}
            </Button>
          </div>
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
              It will no longer appear in your bills list. Its record is kept, not deleted.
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
