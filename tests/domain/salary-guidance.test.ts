// tests/domain/salary-guidance.test.ts -- the notes beside a salary's start month. Values invented.
import { expect, test } from "vitest";
import { futureSalaryNote, futureSalarySetupNote, nextMonth, startsLater } from "../../src/domain/salary-guidance";

test("a later start month gets the note; this month or an earlier one does not", () => {
  expect(futureSalaryNote("2027-02", "2026-12-09")).toBe(
    "This salary is counted starting in February 2027. If you are paid now, enter your current pay and add the new job as a what-if.",
  );
  expect(futureSalaryNote("2026-12", "2026-12-09")).toBeNull();
  expect(futureSalaryNote("2025-06", "2026-12-09")).toBeNull();
  expect(futureSalaryNote("", "2026-12-09")).toBeNull();
});

test("the month after today crosses the year", () => {
  expect(nextMonth("2026-12-31")).toBe("2027-01");
  expect(startsLater("2027-01", "2026-12-31")).toBe(true);
  expect(startsLater("2026-12", "2026-12-31")).toBe(false);
});

test("setup's note says the start month once and points a new job to What if once", () => {
  expect(futureSalarySetupNote("2027-01", "2026-12-09")).toBe(
    "This salary is counted starting in January 2027. Starting a new job? Keep your current pay here and add the new job as a what-if.",
  );
  expect(futureSalarySetupNote("2026-12", "2026-12-09")).toBeNull();
});
