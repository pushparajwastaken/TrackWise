import { z } from "zod";

/**
 * The app's calendar zone: "today", the current month and week are reckoned in
 * IST everywhere (forms, API, SQL) so client and server always agree.
 */
export const APP_TIME_ZONE = "Asia/Kolkata";

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Today's date as YYYY-MM-DD in the given zone (default: the app zone). */
export function todayLocal(
  now: Date = new Date(),
  timeZone: string = APP_TIME_ZONE,
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** True only for a real calendar date written exactly as YYYY-MM-DD (years 1900–2100). */
export function isValidYmd(value: string): boolean {
  const match = YMD.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

export const ymdSchema = z
  .string("Date is required")
  .refine(isValidYmd, "Date must be a real date in YYYY-MM-DD format");

/**
 * Formats a YYYY-MM-DD calendar date for display (en-IN) without converting it
 * through the local zone, so the day never shifts. Legacy ISO timestamps use
 * their date part; anything else is returned unchanged.
 */
export function formatYmd(
  value: string,
  options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
  },
): string {
  const ymd = /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : value;
  if (!isValidYmd(ymd)) return value;
  const [year, month, day] = ymd.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}
