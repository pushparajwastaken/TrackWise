import { test } from "vitest";
import assert from "node:assert/strict";
import {
  computeProgress,
  daysBetween,
  hasAtMostTwoDecimals,
  isUuid,
  isValidISODate,
  summarizeContributions,
  todayISO,
} from "./savings.ts";

test("isValidISODate accepts real calendar dates only", () => {
  assert.equal(isValidISODate("2026-12-10"), true);
  assert.equal(isValidISODate("2028-02-29"), true);
  assert.equal(isValidISODate("2026-02-29"), false);
  assert.equal(isValidISODate("2026-02-30"), false);
  assert.equal(isValidISODate("2026-13-01"), false);
  assert.equal(isValidISODate("2026-1-01"), false);
  assert.equal(isValidISODate("2026-12-10T00:00:00Z"), false);
  assert.equal(isValidISODate(""), false);
});

test("isUuid rejects non-uuid path ids", () => {
  assert.equal(isUuid("3f2b8c4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f"), true);
  assert.equal(isUuid("123"), false);
  assert.equal(isUuid("3f2b8c4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f; DROP"), false);
});

test("todayISO uses the IST calendar date", () => {
  assert.equal(todayISO(new Date("2026-12-10T23:30:00Z")), "2026-12-11");
  assert.equal(todayISO(new Date("2026-12-10T00:00:00+05:30")), "2026-12-10");
});

test("summarizeContributions totals all rows and only this month's for thisMonth", () => {
  const rows = [
    { amount: 500, contributedOn: "2026-12-01" },
    { amount: 250.5, contributedOn: "2026-12-10" },
    { amount: 1000, contributedOn: "2026-11-30" },
    { amount: 300, contributedOn: "2025-12-05" }, // same month, last year
  ];
  assert.deepEqual(summarizeContributions(rows, "2026-12-10"), {
    totalSaved: 2050.5,
    thisMonth: 750.5,
    count: 4,
  });
  assert.deepEqual(summarizeContributions([], "2026-12-10"), {
    totalSaved: 0,
    thisMonth: 0,
    count: 0,
  });
});

test("summarizeContributions adds without floating point drift", () => {
  const rows = [0.1, 0.2].map((amount) => ({ amount, contributedOn: "2026-12-01" }));
  assert.equal(summarizeContributions(rows, "2026-12-10").totalSaved, 0.3);
});

test("daysBetween crosses month and year boundaries", () => {
  assert.equal(daysBetween("2026-12-10", "2026-12-10"), 0);
  assert.equal(daysBetween("2026-12-10", "2027-01-09"), 30);
  assert.equal(daysBetween("2026-12-10", "2026-12-07"), -3);
});

test("hasAtMostTwoDecimals", () => {
  assert.equal(hasAtMostTwoDecimals(100), true);
  assert.equal(hasAtMostTwoDecimals(99.99), true);
  assert.equal(hasAtMostTwoDecimals(0.1 + 0.2), true);
  assert.equal(hasAtMostTwoDecimals(1.005), false);
});

const today = "2026-12-10";

test("computeProgress: nothing saved yet", () => {
  const p = computeProgress({ targetAmount: 1000, savedAmount: 0, deadline: "2026-12-20", today });
  assert.deepEqual(p, {
    savedAmount: 0,
    targetAmount: 1000,
    remainingAmount: 1000,
    percent: 0,
    isComplete: false,
    daysLeft: 10,
    isOverdue: false,
  });
});

test("computeProgress: partial progress rounds the percent down", () => {
  const p = computeProgress({ targetAmount: 3000, savedAmount: 1000, deadline: today, today });
  assert.equal(p.percent, 33.3);
  assert.equal(p.remainingAmount, 2000);
  assert.equal(p.daysLeft, 0);
  assert.equal(p.isOverdue, false);
});

test("computeProgress: 99.99% is not reported as complete", () => {
  const p = computeProgress({ targetAmount: 10000, savedAmount: 9999, deadline: today, today });
  assert.equal(p.percent, 99.9);
  assert.equal(p.isComplete, false);
});

test("computeProgress: over-funded caps at 100% with nothing remaining", () => {
  const p = computeProgress({ targetAmount: 500, savedAmount: 750.5, deadline: "2026-12-01", today });
  assert.equal(p.percent, 100);
  assert.equal(p.remainingAmount, 0);
  assert.equal(p.isComplete, true);
  assert.equal(p.isOverdue, false, "a completed goal is never overdue");
});

test("computeProgress: past deadline and not complete is overdue", () => {
  const p = computeProgress({ targetAmount: 500, savedAmount: 100, deadline: "2026-12-07", today });
  assert.equal(p.daysLeft, -3);
  assert.equal(p.isOverdue, true);
});

test("computeProgress: avoids floating point drift in money", () => {
  const p = computeProgress({ targetAmount: 0.3, savedAmount: 0.1 + 0.2, deadline: today, today });
  assert.equal(p.isComplete, true);
  assert.equal(p.remainingAmount, 0);
});
