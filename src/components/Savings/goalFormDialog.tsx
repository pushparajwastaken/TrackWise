"use client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import API from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import { todayLocal } from "@/lib/localDate";
import type { SavingsGoal } from "@/lib/savingsGoals";
import { isAxiosError } from "axios";
import { useRef, useState } from "react";
import { toast } from "sonner";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When set, the dialog edits this goal; otherwise it creates one. */
  goal?: SavingsGoal | null;
  onSaved: () => void;
};

const emptyForm = { name: "", targetAmount: "", deadline: "", initialAmount: "" };

export const GoalFormDialog = ({ open, onOpenChange, goal, onSaved }: Props) => {
  const isEdit = !!goal;
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [lastOpen, setLastOpen] = useState(false);
  // Retrying the same goal after a lost reply reuses its key, so the server
  // stores it once. Any change to the goal gets a new key.
  const lastAttempt = useRef<{ payload: string; key: string } | null>(null);

  // Reset the form each time the dialog opens.
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setForm(
        goal
          ? {
              name: goal.name,
              targetAmount: String(goal.targetAmount),
              deadline: goal.deadline,
              initialAmount: "",
            }
          : emptyForm,
      );
    }
  }

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const body = {
        name: form.name,
        targetAmount: Number(form.targetAmount),
        deadline: form.deadline,
      };
      if (isEdit) {
        await API.patch(`/api/savings-goals/${goal.id}`, body);
        toast("Goal updated");
      } else {
        const newGoal = {
          ...body,
          ...(form.initialAmount
            ? { initialAmount: Number(form.initialAmount) }
            : {}),
        };
        const payload = JSON.stringify(newGoal);
        if (lastAttempt.current?.payload !== payload) {
          lastAttempt.current = { payload, key: crypto.randomUUID() };
        }
        await API.post("/api/savings-goals", newGoal, {
          headers: { "Idempotency-Key": lastAttempt.current.key },
        });
        lastAttempt.current = null;
        toast("Goal created", { description: form.name });
      }
      onOpenChange(false);
      onSaved();
    } catch (error) {
      // 4xx = rejected outright, so the key is done; keep it for network/5xx retries.
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) lastAttempt.current = null;
      toast(isEdit ? "Failed to update goal" : "Failed to create goal", {
        description: getApiErrorMessage(error),
      });
    } finally {
      setSaving(false);
    }
  };

  // An overdue goal keeps its existing deadline as the earliest allowed date.
  const today = todayLocal();
  const minDeadline = goal && goal.deadline < today ? goal.deadline : today;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Savings Goal" : "New Savings Goal"}</DialogTitle>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={onSubmit}>
          <div className="grid gap-1">
            <Label htmlFor="goal-name">Goal name</Label>
            <Input
              id="goal-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Emergency fund"
              maxLength={100}
              required
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="goal-target">Target amount (₹)</Label>
            <Input
              id="goal-target"
              type="number"
              min="0.01"
              step="0.01"
              value={form.targetAmount}
              onChange={(e) => setForm({ ...form, targetAmount: e.target.value })}
              placeholder="50000"
              required
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="goal-deadline">Deadline</Label>
            <Input
              id="goal-deadline"
              type="date"
              min={minDeadline}
              value={form.deadline}
              onChange={(e) => setForm({ ...form, deadline: e.target.value })}
              required
            />
          </div>
          {!isEdit && (
            <div className="grid gap-1">
              <Label htmlFor="goal-initial">Already saved (₹)</Label>
              <Input
                id="goal-initial"
                type="number"
                min="0"
                step="0.01"
                value={form.initialAmount}
                onChange={(e) =>
                  setForm({ ...form, initialAmount: e.target.value })
                }
                placeholder="Optional"
              />
            </div>
          )}
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : isEdit ? "Save Changes" : "Create Goal"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
};
