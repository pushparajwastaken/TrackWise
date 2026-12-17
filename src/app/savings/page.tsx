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
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { GoalCard } from "@/components/Savings/goalCard";
import { GoalFormDialog } from "@/components/Savings/goalFormDialog";
import { SavingsHistory } from "@/components/Savings/history";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import API from "@/lib/axios";
import type { SavingsGoal, SavingsHistoryEntry } from "@/lib/savingsGoals";
import { Plus } from "lucide-react";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

type Savings = { goals: SavingsGoal[]; contributions: SavingsHistoryEntry[] };

async function loadSavings(): Promise<Savings> {
  const [goals, history] = await Promise.all([
    API.get("/api/savings-goals"),
    API.get("/api/savings-goals/contributions"),
  ]);
  return {
    goals: goals.data.goals ?? [],
    contributions: history.data.contributions ?? [],
  };
}

const showLoadError = (error: unknown) =>
  toast("Failed to load savings", { description: getApiErrorMessage(error) });

export default function SavingsPage() {
  const [{ goals, contributions }, setSavings] = useState<Savings>({
    goals: [],
    contributions: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SavingsGoal | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavingsGoal | null>(null);

  // Runs on first load, after every change, and from "Try again".
  const refresh = useCallback(
    () =>
      loadSavings()
        .then((loaded) => {
          setSavings(loaded);
          setLoadFailed(false);
        })
        .catch((error) => {
          setLoadFailed(true);
          showLoadError(error);
        })
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  // A failed load must not look like an account with no savings.
  const nothingLoaded = loadFailed && goals.length === 0;

  const openCreate = () => {
    setEditTarget(null);
    setFormOpen(true);
  };

  const openEdit = (goal: SavingsGoal) => {
    setEditTarget(goal);
    setFormOpen(true);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await API.delete(`/api/savings-goals/${deleteTarget.id}`);
      toast("Goal deleted", { description: deleteTarget.name });
      setDeleteTarget(null);
      refresh();
    } catch (error) {
      toast("Failed to delete goal", { description: getApiErrorMessage(error) });
    }
  };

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
          <Link href="/bills" className="link-items">
            Bills
          </Link>
          <button className="btn" onClick={() => signOut({ callbackUrl: "/" })}>
            Sign Out
          </button>
        </div>
      </nav>

      <div className="pb-10 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">Savings Goals</h1>
          <Button onClick={openCreate} className="flex items-center gap-2">
            <Plus className="h-4 w-4" />
            New Goal
          </Button>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-44 w-full" />
            ))}
          </div>
        ) : nothingLoaded ? (
          <Card>
            <CardContent>
              <div className="flex flex-col items-center gap-3 py-10" role="alert">
                <p className="text-sm text-muted-foreground">Couldn&apos;t load your savings.</p>
                <Button variant="outline" onClick={refresh}>
                  Try again
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : goals.length === 0 ? (
          <Card>
            <CardContent>
              <p className="text-sm text-muted-foreground text-center py-10">
                No savings goals yet. Create one to start tracking.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {goals.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                onEdit={openEdit}
                onDelete={setDeleteTarget}
                onContributed={refresh}
              />
            ))}
          </div>
        )}

        {!nothingLoaded && (
          <SavingsHistory contributions={contributions} goals={goals} loading={loading} />
        )}
      </div>

      <GoalFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        goal={editTarget}
        onSaved={refresh}
      />

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleteTarget?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The goal and all of its recorded contributions will be removed.
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
