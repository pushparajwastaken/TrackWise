"use client";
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
import { Progress } from "@/components/ui/progress";
import API from "@/lib/axios";
import type { SavingsGoal } from "@/lib/savingsGoals";
import { PiggyBank, Pencil, Plus, Trash2 } from "lucide-react";
import { isAxiosError } from "axios";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import { formatYmd, todayLocal } from "@/lib/localDate";
import { formatINR } from "@/lib/money";
import { useRef, useState } from "react";
import { toast } from "sonner";

type Props = {
  goal: SavingsGoal;
  onEdit: (goal: SavingsGoal) => void;
  onDelete: (goal: SavingsGoal) => void;
  onContributed: () => void;
};

function statusText(goal: SavingsGoal): string {
  const { isComplete, isOverdue, daysLeft } = goal.progress;
  if (isComplete) return "Goal reached";
  if (isOverdue) return `Overdue by ${-daysLeft} day${daysLeft === -1 ? "" : "s"}`;
  if (daysLeft === 0) return "Due today";
  return `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`;
}

export const GoalCard = ({ goal, onEdit, onDelete, onContributed }: Props) => {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ amount: "", contributedOn: "", note: "" });
  const { progress } = goal;
  // One key per contribution: a retry after a failed/timed-out request reuses it
  // so the server stores it at most once. Editing the form means a new one.
  const idempotencyKey = useRef<string | null>(null);

  const updateForm = (patch: Partial<typeof form>) => {
    idempotencyKey.current = null;
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const openContribution = () => {
    updateForm({ amount: "", contributedOn: todayLocal(), note: "" });
    setOpen(true);
  };

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      await API.post(
        `/api/savings-goals/${goal.id}/contributions`,
        {
          amount: Number(form.amount),
          contributedOn: form.contributedOn || undefined,
          note: form.note || undefined,
        },
        { headers: { "Idempotency-Key": idempotencyKey.current } },
      );
      idempotencyKey.current = null;
      toast("Contribution added", {
        description: `${formatINR(form.amount)} added to ${goal.name}`,
      });
      setOpen(false);
      onContributed();
    } catch (error) {
      // 4xx = rejected outright, so the key is done; keep it for network/5xx retries.
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) {
        idempotencyKey.current = null;
      }
      toast("Unable to add contribution", { description: getApiErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        {/* min-w-0: a long name is cut short instead of pushing the buttons out of the card. */}
        <div className="flex min-w-0 items-start justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2 min-w-0">
            <PiggyBank className="h-4 w-4 shrink-0" />
            <span className="truncate" title={goal.name}>
              {goal.name}
            </span>
          </CardTitle>
          <div className="flex shrink-0 gap-2">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              onClick={() => onEdit(goal)}
              aria-label={`Edit ${goal.name}`}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="destructive"
              className="h-8 w-8"
              onClick={() => onDelete(goal)}
              aria-label={`Delete ${goal.name}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex justify-between text-sm text-muted-foreground">
          <span>Saved: {formatINR(progress.savedAmount)}</span>
          <span>Target: {formatINR(progress.targetAmount)}</span>
        </div>
        <Progress value={progress.percent} className="h-2" />
        <div className="flex justify-between text-sm">
          <span>{progress.percent}%</span>
          <span className={progress.isOverdue ? "text-destructive" : "text-muted-foreground"}>
            {statusText(goal)}
          </span>
        </div>
        <div className="flex justify-between items-center pt-1">
          <span className="text-sm text-muted-foreground">
            {progress.isComplete
              ? "Fully funded"
              : `${formatINR(progress.remainingAmount)} to go · by ${formatYmd(goal.deadline)}`}
          </span>
          <Button size="sm" className="flex items-center gap-1.5" onClick={openContribution}>
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add to {goal.name}</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={onSubmit}>
            <div className="grid gap-1">
              <Label htmlFor={`amount-${goal.id}`}>Amount (₹)</Label>
              <Input
                id={`amount-${goal.id}`}
                type="number"
                min="0.01"
                step="0.01"
                value={form.amount}
                onChange={(e) => updateForm({ amount: e.target.value })}
                required
                autoFocus
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`date-${goal.id}`}>Date</Label>
              <Input
                id={`date-${goal.id}`}
                type="date"
                max={todayLocal()}
                value={form.contributedOn}
                onChange={(e) => updateForm({ contributedOn: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`note-${goal.id}`}>Note</Label>
              <Input
                id={`note-${goal.id}`}
                maxLength={200}
                value={form.note}
                onChange={(e) => updateForm({ note: e.target.value })}
                placeholder="Optional"
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Add Contribution"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
};
