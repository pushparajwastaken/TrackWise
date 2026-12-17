import { test } from "vitest";
import assert from "node:assert/strict";
import {
  APP_TIME_ZONE,
  formatYmd,
  isValidYmd,
  todayLocal,
  ymdSchema,
} from "./localDate.ts";

test("app time zone is Asia/Kolkata", () => {
  assert.equal(APP_TIME_ZONE, "Asia/Kolkata");
});

test("todayLocal gives the IST date late in the IST evening and after midnight", () => {
  // 2026-12-10 23:45 IST = 18:15 UTC: still the 10th in IST.
  assert.equal(todayLocal(new Date("2026-12-10T18:15:00Z")), "2026-12-10");
  // 2026-12-11 00:30 IST = 2026-12-10 19:00 UTC: UTC still says the 10th, IST says the 11th.
  assert.equal(todayLocal(new Date("2026-12-10T19:00:00Z")), "2026-12-11");
  // Year rollover in IST before UTC.
  assert.equal(todayLocal(new Date("2026-12-31T20:00:00Z")), "2027-01-01");
});

test("todayLocal accepts another time zone", () => {
  assert.equal(todayLocal(new Date("2026-12-10T19:00:00Z"), "UTC"), "2026-12-10");
  assert.equal(
    todayLocal(new Date("2026-12-11T03:00:00Z"), "America/Los_Angeles"),
    "2026-12-10",
  );
});

test("isValidYmd accepts real calendar dates, including leap days", () => {
  for (const ok of ["2026-12-11", "2024-02-29", "2000-02-29", "1900-01-01", "2100-12-31"]) {
    assert.equal(isValidYmd(ok), true, ok);
  }
});

test("isValidYmd rejects impossible dates, bad formats and out-of-range years", () => {
  for (const bad of [
    "2025-02-29", // not a leap year
    "1900-02-29", // century, not a leap year
    "2026-02-30",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-12-00",
    "2026-1-05",
    "26-12-11",
    "2026/12/11",
    "2026-12-11T00:00:00Z",
    " 2026-12-11",
    "",
    "1899-12-31",
    "2101-01-01",
  ]) {
    assert.equal(isValidYmd(bad), false, bad);
  }
});

test("ymdSchema passes valid dates through and rejects invalid ones with a message", () => {
  assert.equal(ymdSchema.parse("2024-02-29"), "2024-02-29");
  const result = ymdSchema.safeParse("2025-02-29");
  assert.equal(result.success, false);
  assert.match(result.error!.issues[0].message, /YYYY-MM-DD/);
  assert.equal(ymdSchema.safeParse(20261211).success, false);
});

test("formatYmd displays the same calendar day regardless of the runtime zone", () => {
  assert.equal(formatYmd("2026-12-01"), "1 Dec 2026");
  assert.equal(formatYmd("2024-02-29"), "29 Feb 2024");
  assert.equal(formatYmd("2026-12-07", { day: "numeric", month: "short" }), "7 Dec");
});

test("formatYmd tolerates legacy ISO timestamps by using their date part", () => {
  assert.equal(formatYmd("2026-12-01T00:00:00.000Z"), "1 Dec 2026");
});

test("formatYmd returns non-date input unchanged", () => {
  assert.equal(formatYmd("not a date"), "not a date");
});
