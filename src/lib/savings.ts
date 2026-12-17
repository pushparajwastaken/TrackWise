// Pure helpers for Savings Goals: dates as "YYYY-MM-DD" strings and money in
// rupees with at most 2 decimals. No I/O.
import { todayLocal } from "./localDate.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidISODate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** Today's calendar date in the app zone (IST), whatever zone the server runs in. */
export function todayISO(now: Date = new Date()): string {
  return todayLocal(now);
}

/** Whole calendar days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / DAY_MS);
}

/** True when the number has no more than 2 decimal places. */
export function hasAtMostTwoDecimals(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

function toCents(value: number): number {
  return Math.round(value * 100);
}

/** Savings History totals, added in paise. `today` (YYYY-MM-DD) sets "this month". */
export function summarizeContributions(
  rows: { amount: number; contributedOn: string }[],
  today: string,
) {
  const month = today.slice(0, 7);
  let totalCents = 0;
  let monthCents = 0;
  for (const row of rows) {
    const cents = toCents(row.amount);
    totalCents += cents;
    if (row.contributedOn.slice(0, 7) === month) monthCents += cents;
  }
  return {
    totalSaved: totalCents / 100,
    thisMonth: monthCents / 100,
    count: rows.length,
  };
}

export type GoalProgress = {
  savedAmount: number;
  targetAmount: number;
  remainingAmount: number;
  /** 0–100, one decimal place, capped at 100 when over-funded. */
  percent: number;
  isComplete: boolean;
  /** Days from today to the deadline; negative once it has passed. */
  daysLeft: number;
  isOverdue: boolean;
};

export function computeProgress(input: {
  targetAmount: number;
  savedAmount: number;
  deadline: string;
  today: string;
}): GoalProgress {
  const targetCents = toCents(input.targetAmount);
  const savedCents = toCents(input.savedAmount);
  const isComplete = targetCents > 0 && savedCents >= targetCents;
  const rawPercent = targetCents > 0 ? (savedCents / targetCents) * 100 : 0;
  const percent = Math.min(100, Math.floor(rawPercent * 10) / 10);
  const daysLeft = daysBetween(input.today, input.deadline);

  return {
    savedAmount: savedCents / 100,
    targetAmount: targetCents / 100,
    remainingAmount: Math.max(0, targetCents - savedCents) / 100,
    percent,
    isComplete,
    daysLeft,
    isOverdue: !isComplete && daysLeft < 0,
  };
}
