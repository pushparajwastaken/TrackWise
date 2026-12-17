"use client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import API from "@/lib/axios";
import { computeBudgetProgress } from "@/lib/dailyBudget";
import { cn } from "@/lib/utils";
import { Pencil, Wallet, type LucideIcon } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import {
  AMOUNT_INPUT_HINT,
  MAX_AMOUNT,
  formatINR,
  parseAmountInput,
} from "@/lib/money";

type Props = {
  title: string;
  /** Field sent to POST /api/budget. A daily budget may be 0 (no limit). */
  field: "budget" | "dailyBudget";
  budget: number;
  /** Summed exactly in SQL; expenses only. */
  spent: number;
  /** Income for the period, shown for information when given. */
  received?: number;
  loading: boolean;
  onRefresh: () => void;
  icon?: LucideIcon;
};

export const BudgetLeft = ({
  title,
  field,
  budget,
  spent,
  received,
  loading,
  onRefresh,
  icon: Icon = Wallet,
}: Props) => {
  const inputId = useId();
  const isDaily = field === "dailyBudget";
  const [editing, setEditing] = useState(false);
  const [budgetInput, setBudgetInput] = useState("");
  const [pending, setPending] = useState(false);

  const saveBudget = async () => {
    if (pending) return;
    const clearsLimit = isDaily && /^0+(\.0{1,2})?$/.test(budgetInput.trim());
    const value = clearsLimit ? 0 : parseAmountInput(budgetInput);
    if (value === null) {
      toast("Failed to update budget", { description: AMOUNT_INPUT_HINT });
      return;
    }
    setPending(true);
    try {
      await API.post("/api/budget", { [field]: value });
      toast("Budget updated");
      setEditing(false);
      onRefresh();
    } catch (error) {
      toast("Failed to update budget", {
        description: getApiErrorMessage(error),
      });
    } finally {
      setPending(false);
    }
  };

  const progress = computeBudgetProgress(budget, spent);
  const startEditing = () => {
    setBudgetInput(progress.isSet ? String(progress.budget) : "");
    setEditing(true);
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Icon className="h-4 w-4" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-16 w-full" />
        ) : editing ? (
          <div className="flex gap-2 items-end">
            <div className="grid gap-1 flex-1">
              <Label htmlFor={inputId}>
                {isDaily ? "Daily limit (₹), 0 for none" : "Set Budget (₹)"}
              </Label>
              <Input
                id={inputId}
                type="number"
                inputMode="decimal"
                step="0.01"
                min={isDaily ? "0" : "0.01"}
                max={MAX_AMOUNT}
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                placeholder="e.g. 5000"
                autoFocus
              />
            </div>
            <Button
              onClick={saveBudget}
              size="sm"
              disabled={pending}
              aria-busy={pending}
            >
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </div>
        ) : isDaily && !progress.isSet ? (
          <div className="flex justify-between items-center gap-2">
            <span className="text-sm text-muted-foreground">
              No daily limit set. Spent today: {formatINR(progress.spent)}
            </span>
            <Button variant="outline" size="sm" onClick={startEditing}>
              Set Limit
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Spent: {formatINR(progress.spent)}</span>
              <span>Budget: {formatINR(progress.budget)}</span>
            </div>
            <Progress
              value={Math.min(progress.utilization ?? 0, 100)}
              className={cn(
                "h-2",
                progress.isOver &&
                  "[&>[data-slot=progress-indicator]]:bg-destructive",
              )}
            />
            {received !== undefined && (
              <p className="text-sm text-muted-foreground">
                Received this month: {formatINR(received)}{" "}
                <span className="text-xs">(not added to your budget)</span>
              </p>
            )}
            <div className="flex justify-between items-center pt-1">
              {progress.isOver ? (
                <span className="text-lg font-semibold text-destructive">
                  {formatINR(-progress.remaining)} over
                </span>
              ) : (
                <span className="text-lg font-semibold">
                  {formatINR(progress.remaining)} left
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                className="flex items-center gap-1.5"
                onClick={startEditing}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Budget
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
