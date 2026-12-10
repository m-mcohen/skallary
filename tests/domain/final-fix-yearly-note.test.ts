// tests/domain/final-fix-yearly-note.test.ts
//
// What if: the statement's Left over leaves out a twelfth of the yearly bills, which Check a salary and the headline
// count. The table says so when there are yearly bills. Invented figures only.
import { describe, expect, test } from "vitest";
import { incomeStatement } from "../../src/domain/income-statement";
import { DEFAULT_SALARY_ASSUMPTIONS, w2Breakdown, type SalaryAssumptions } from "../../src/domain/salary";

const A: SalaryAssumptions = { ...DEFAULT_SALARY_ASSUMPTIONS, premiumMonthlyCents: 66_000, premiumFromSettings: true, maaserRate: 0.1, children: 1 };
const run = (a: SalaryAssumptions) => incomeStatement({ breakdown: w2Breakdown(15_000_000, 0, a), assumptions: a, charityLineMonthlyCents: 0, expenses: [] });

describe("the What if table names the yearly bills it leaves out", () => {
  test("yearly bills of $1,560 a year: the table says $130.00 a month is left out and moves no figure", () => {
    const withBills = run({ ...A, yearlyBillsAnnualCents: 156_000 });
    expect(withBills.notes.join(" ")).toContain("$130.00 a month for yearly bills");
    expect(withBills.notes.join(" ")).not.toMatch(/higher|lower/);
    expect(withBills.monthly).toEqual(run(A).monthly);
  });
  test("no yearly bills: no such note", () => {
    expect(run(A).notes.join(" ")).not.toContain("yearly bills");
  });
});
