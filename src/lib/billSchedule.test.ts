import { afterEach, describe, expect, it, vi } from "vitest";
import { billStatus, nextDueDate, occurrence, today } from "./billSchedule";

describe("occurrence", () => {
  it("returns the start date for n = 0", () => {
    expect(occurrence("2026-03-15", "monthly", 0)).toBe("2026-03-15");
  });

  it("adds whole weeks for weekly bills, across month and year ends", () => {
    expect(occurrence("2026-12-28", "weekly", 1)).toBe("2027-01-04");
    expect(occurrence("2026-01-29", "weekly", 1)).toBe("2026-02-05");
  });

  it("clamps the 31st to shorter months and recovers afterwards", () => {
    expect(occurrence("2026-01-31", "monthly", 1)).toBe("2026-02-28");
    expect(occurrence("2026-01-31", "monthly", 2)).toBe("2026-03-31");
    expect(occurrence("2026-01-31", "monthly", 3)).toBe("2026-04-30");
  });

  it("uses Feb 29 in leap years", () => {
    expect(occurrence("2028-01-31", "monthly", 1)).toBe("2028-02-29");
    expect(occurrence("2024-02-29", "yearly", 1)).toBe("2025-02-28");
    expect(occurrence("2024-02-29", "yearly", 4)).toBe("2028-02-29");
  });

  it("steps quarterly across a year boundary", () => {
    expect(occurrence("2026-11-30", "quarterly", 1)).toBe("2027-02-28");
    expect(occurrence("2026-11-30", "quarterly", 2)).toBe("2027-05-30");
  });

  it("steps yearly", () => {
    expect(occurrence("2026-06-01", "yearly", 3)).toBe("2029-06-01");
  });
});

describe("nextDueDate", () => {
  it("returns the start date when it is in the future", () => {
    expect(nextDueDate("2027-01-10", "monthly", "2026-12-10")).toBe("2027-01-10");
  });

  it("returns a due date falling exactly on `from`", () => {
    expect(nextDueDate("2026-01-10", "monthly", "2026-12-10")).toBe("2026-12-10");
  });

  it("returns the first due date after `from` for a past start", () => {
    expect(nextDueDate("2026-01-05", "monthly", "2026-12-10")).toBe("2027-01-05");
    expect(nextDueDate("2026-01-31", "monthly", "2026-02-01")).toBe("2026-02-28");
    expect(nextDueDate("2026-12-01", "weekly", "2026-12-10")).toBe("2026-12-15");
  });
});

describe("billStatus", () => {
  it("is overdue before today", () => {
    expect(billStatus("2026-12-09", "2026-12-10")).toBe("overdue");
  });

  it("is due soon from today up to 7 days ahead", () => {
    expect(billStatus("2026-12-10", "2026-12-10")).toBe("due_soon");
    expect(billStatus("2026-12-17", "2026-12-10")).toBe("due_soon");
  });

  it("is upcoming more than 7 days ahead", () => {
    expect(billStatus("2026-12-18", "2026-12-10")).toBe("upcoming");
  });
});

describe("today", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("is the IST date even when the server runs in UTC", () => {
    vi.stubEnv("TZ", "UTC");
    // 01:00 on 12 Dec in India is still 11 Dec in UTC.
    vi.useFakeTimers({ now: new Date("2026-12-11T19:30:00Z") });
    expect(today()).toBe("2026-12-12");
  });
});
