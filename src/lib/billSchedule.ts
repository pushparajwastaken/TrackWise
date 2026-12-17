// Due-date arithmetic for recurring bills. All dates are "YYYY-MM-DD" strings
// handled in UTC so results never shift with the server or browser timezone.

import { todayLocal } from "./localDate";

export const BILL_FREQUENCIES = ["weekly", "monthly", "quarterly", "yearly"] as const;
export type BillFrequency = (typeof BILL_FREQUENCIES)[number];

export type BillStatus = "overdue" | "due_soon" | "upcoming";

const MONTHS_PER_PERIOD: Record<Exclude<BillFrequency, "weekly">, number> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

const DUE_SOON_DAYS = 7;

function parse(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function format(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The n-th due date (n = 0 is the start date). Month-based schedules keep the
 *  start date's day, clamped to the last day of shorter months. */
export function occurrence(startDate: string, frequency: BillFrequency, n: number): string {
  const start = parse(startDate);
  if (frequency === "weekly") {
    return format(new Date(start.getTime() + n * 7 * 86_400_000));
  }
  const monthIndex = start.getUTCMonth() + n * MONTHS_PER_PERIOD[frequency];
  const year = start.getUTCFullYear() + Math.floor(monthIndex / 12);
  const month = monthIndex % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return format(new Date(Date.UTC(year, month, Math.min(start.getUTCDate(), lastDay))));
}

/** First due date on or after `from` (never before the start date). */
export function nextDueDate(startDate: string, frequency: BillFrequency, from: string): string {
  let n = 0;
  let due = occurrence(startDate, frequency, n);
  while (due < from) {
    n += 1;
    due = occurrence(startDate, frequency, n);
  }
  return due;
}

/** The calendar day after `date`. */
export function dayAfter(date: string): string {
  return format(new Date(parse(date).getTime() + 86_400_000));
}

/** Today's calendar date in the app zone (IST), whatever zone the server runs in. */
export function today(): string {
  return todayLocal();
}

export function billStatus(nextDue: string, todayDate: string): BillStatus {
  if (nextDue < todayDate) return "overdue";
  const days = (parse(nextDue).getTime() - parse(todayDate).getTime()) / 86_400_000;
  return days <= DUE_SOON_DAYS ? "due_soon" : "upcoming";
}
