"use client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { formatRupees, toCents } from "@/lib/billPayments";
import { today } from "@/lib/billSchedule";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import { formatYmd } from "@/lib/localDate";
import { isAxiosError } from "axios";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export type PayableBill = {
  id: string;
  name: string;
  amount: string;
  next_due_date: string;
  period_paid: string;
};

type Payment = {
  id: string;
  amount: string;
  paid_on: string;
  period_due_date: string;
  status: "paid" | "partial";
  note: string | null;
};

/** Mount with key={bill.id} and only while open: each opening gets a fresh
 *  idempotency key, which is reused if the user retries a failed submit. */
export function RecordPaymentDialog({
  bill,
  onClose,
  onRecorded,
}: {
  bill: PayableBill;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const remainingCents = toCents(bill.amount) - toCents(bill.period_paid);
  const [amount, setAmount] = useState(() => (remainingCents / 100).toFixed(2));
  const [paidOn, setPaidOn] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const res = await API.post(`/api/bills/${bill.id}/payments`, {
        amount: Number(amount),
        paidOn,
        note: note || undefined,
        idempotencyKey,
        expectedDueDate: bill.next_due_date,
      });
      toast(res.data.replayed ? "Payment was already recorded" : "Payment recorded", {
        description: `${formatRupees(toCents(res.data.payment.amount))} for ${bill.name}`,
      });
      onRecorded();
    } catch (error) {
      toast("Failed to record payment", { description: getApiErrorMessage(error) });
      // 409: this form is out of date, so close it and reload the bill.
      if (isAxiosError(error) && error.response?.status === 409) onRecorded();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record payment: {bill.name}</DialogTitle>
          <DialogDescription>
            For the period due {formatYmd(bill.next_due_date)}.{" "}
            {formatRupees(remainingCents)} of {formatRupees(toCents(bill.amount))}{" "}
            remaining. This is added to your transactions as spending, so don&apos;t enter it there too.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={handleSubmit}>
          <div className="grid gap-1">
            <Label htmlFor="payment-amount">Amount (₹)</Label>
            <Input
              id="payment-amount"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="payment-date">Paid on</Label>
            <Input
              id="payment-date"
              type="date"
              max={today()}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
              required
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="payment-note">Note (optional)</Label>
            <Input
              id="payment-note"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={saving}>
            {saving ? "Recording…" : "Record Payment"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Mount with key={billId} and only while open. */
export function PaymentHistoryDialog({
  billId,
  billName,
  onClose,
}: {
  billId: string;
  billName: string;
  onClose: () => void;
}) {
  const [payments, setPayments] = useState<Payment[] | null>(null);

  useEffect(() => {
    API.get(`/api/bills/${billId}/payments`)
      .then((res) => setPayments(res.data.payments ?? []))
      .catch((error) => {
        toast("Failed to load payment history", { description: getApiErrorMessage(error) });
        setPayments([]);
      });
  }, [billId]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Payment history: {billName}</DialogTitle>
        </DialogHeader>
        {payments === null ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : payments.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No payments recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Paid on</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Period due</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{formatYmd(p.paid_on)}</TableCell>
                    <TableCell>{formatRupees(toCents(p.amount))}</TableCell>
                    <TableCell>{formatYmd(p.period_due_date)}</TableCell>
                    <TableCell>{p.status === "paid" ? "Paid" : "Partial"}</TableCell>
                    <TableCell className="hidden sm:table-cell text-muted-foreground">
                      {p.note || "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
