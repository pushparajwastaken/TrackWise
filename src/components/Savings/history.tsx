"use client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { formatYmd, todayLocal } from "@/lib/localDate";
import { formatINR } from "@/lib/money";
import { summarizeContributions } from "@/lib/savings";
import type { SavingsGoal, SavingsHistoryEntry } from "@/lib/savingsGoals";
import { History as HistoryIcon } from "lucide-react";
import { useState } from "react";

const ALL_GOALS = "all";

type Props = {
  contributions: SavingsHistoryEntry[];
  goals: SavingsGoal[];
  loading: boolean;
};

export const SavingsHistory = ({ contributions, goals, loading }: Props) => {
  const [goalFilter, setGoalFilter] = useState(ALL_GOALS);

  // A filter pointing at a goal that no longer exists falls back to "all".
  const activeFilter = goals.some((g) => g.id === goalFilter)
    ? goalFilter
    : ALL_GOALS;
  const filtered =
    activeFilter === ALL_GOALS
      ? contributions
      : contributions.filter((c) => c.goalId === activeFilter);
  const summary = summarizeContributions(filtered, todayLocal());

  const stats = [
    { label: "Total saved", value: formatINR(summary.totalSaved) },
    { label: "Saved this month", value: formatINR(summary.thisMonth) },
    { label: "Contributions", value: String(summary.count) },
  ];

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardContent>
              <p className="text-xs text-muted-foreground">{stat.label}</p>
              {loading ? (
                <Skeleton className="h-7 w-24 mt-1" />
              ) : (
                <p className="text-xl font-semibold">{stat.value}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="flex items-center gap-2">
              <HistoryIcon className="h-5 w-5" />
              Savings History
            </CardTitle>
            <Select value={activeFilter} onValueChange={setGoalFilter}>
              <SelectTrigger
                className="w-full sm:max-w-xs"
                aria-label="Filter by goal"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_GOALS}>All goals</SelectItem>
                {goals.map((goal) => (
                  <SelectItem key={goal.id} value={goal.id}>
                    {goal.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-10">
              {activeFilter === ALL_GOALS
                ? "No contributions yet."
                : "No contributions for this goal."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-22.5">Date</TableHead>
                    <TableHead className="min-w-25">Goal</TableHead>
                    <TableHead className="min-w-20">Amount</TableHead>
                    <TableHead className="hidden sm:table-cell min-w-30">
                      Note
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>{formatYmd(c.contributedOn)}</TableCell>
                      <TableCell className="font-medium whitespace-normal [overflow-wrap:anywhere]">
                        {c.goalName}
                      </TableCell>
                      <TableCell>{formatINR(c.amount)}</TableCell>
                      <TableCell className="hidden sm:table-cell text-muted-foreground">
                        {c.note || "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
};
