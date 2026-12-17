"use client";
import { useCallback, useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { AddExpense } from "@/components/Dashboard/addExepnse";
import { BudgetLeft } from "@/components/Dashboard/budgetLeft";
import { CategoricalData } from "@/components/Dashboard/categoricalComparisons";
import { Expenses } from "@/components/Dashboard/expenses";
import { WeeklyComparisons } from "@/components/Dashboard/weeklyComparisons";
import API from "@/lib/axios";
import type { ExpenseRow } from "@/lib/expenseColumns";
import { CalendarDays } from "lucide-react";
import Link from "next/link";

export type DashboardData = {
  budget: number;
  /** This month's spend (IST month), summed exactly in SQL. */
  spent: number;
  /** This month's income (IST month); never part of spent or budgetLeft. */
  received: number;
  budgetLeft: number;
  /** Daily spending limit; 0 means no limit is set. */
  dailyBudget: number;
  /** Today's spend (IST day); income is never part of it. */
  spentToday: number;
  /** week = Monday of the week as YYYY-MM-DD; total = exact 2-decimal string. */
  weeklyComparisons: { week: string; total: string }[];
  categorySpent: { category: string; total: string }[];
  lastExpenses: ExpenseRow[];
};

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await API.get("/api/dashboard");
      if (res.data?.success === false) throw new Error(res.data.error);
      setData(res.data);
    } catch (err) {
      console.error(err);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className="dashboard-container font-mono min-h-screen w-full">
      <nav className="navbar-root">
        <div className="logo">TrackWise</div>
        <div className="links">
          <Link href="/expenses" className="link-items">
            Transactions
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

      <div className="dashboard-root pb-10">
        <div className="flex flex-col lg:flex-row gap-4">
          <AddExpense onRefresh={refresh} />
          <div className="flex flex-col gap-4 flex-1 min-w-0">
            <div className="grid gap-4 xl:grid-cols-2">
              <BudgetLeft
                title="Monthly Budget"
                field="budget"
                budget={data?.budget ?? 0}
                spent={data?.spent ?? 0}
                received={data?.received ?? 0}
                loading={loading}
                onRefresh={refresh}
              />
              <BudgetLeft
                title="Today's Budget"
                field="dailyBudget"
                icon={CalendarDays}
                budget={data?.dailyBudget ?? 0}
                spent={data?.spentToday ?? 0}
                loading={loading}
                onRefresh={refresh}
              />
            </div>
            <Expenses data={data} loading={loading} onRefresh={refresh} />
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-4">
          <CategoricalData data={data} loading={loading} />
          <WeeklyComparisons data={data} loading={loading} />
        </div>
      </div>
    </div>
  );
}
