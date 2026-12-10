// tests/domain/final-fix-budget.test.ts
//
// Demo-readiness last fixes. Invented figures only.
// 1. The top bar says "no budget yet" when the plan has no ordinary lines of its own (only yearly-bill rows, or nothing).
// 2. A quarterly or yearly charge counts as planned for when the budget plans for it anywhere in the year, or a yearly bill covers it.
import { describe, expect, test } from "vitest";
import { monthEquation, yearEquation, type EquationInput } from "../../src/domain/equation";
import { auditAgainstBudget, detectRecurring } from "../../src/domain/recurring";
import { linesPlannedInYear, yearlyPlannedCategories } from "../../src/domain/budget";
import { demoSalary } from "../demo";
import type { BigMonth, BudgetLine } from "../../src/domain/plan-types";
import type { Account, NormalizedTxn } from "../../src/domain/types";

const P = "plan-2026";
const ACCOUNTS: Account[] = [{ id: "checking", name: "Pinecrest Joint Checking", type: null, institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }];
const line = (cat: string, amountCents: number, period: string | null = null): BudgetLine => ({ planId: P, planningCategory: cat, period, amountCents, source: "you" });
const WATER: BigMonth = { id: -1, planId: P, planningCategory: "Water", month: "2026-12", label: "Water and sewer", amountCents: 9000, createdAt: "", origin: "yearly-bill" };
const base: EquationInput = {
  prepared: [], accounts: ACCOUNTS, mapping: { Water: "Water", Groceries: "Groceries", Paychecks: "Paychecks" }, lines: [], changes: [], bigMonths: [WATER],
  salary: { ...demoSalary(), currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2026-01" } },
};
const PLAN = { startDate: "2026-01-01", endDate: "2026-12-31" };

describe("the bar's no-budget-yet rule", () => {
  test("the walk-through case: only a yearly bill's $90 row, so the plan has no lines of its own", () => {
    const e = monthEquation(base, "2026-12", "2026-12-09");
    expect(e.budgetCents).toBe(9000); // the figure itself is untouched
    expect(e.hasOwnLines).toBe(false);
    expect(yearEquation(base, PLAN, "2026-12-09").hasOwnLines).toBe(false);
  });

  test("nothing at all is also no budget", () => {
    expect(monthEquation({ ...base, bigMonths: [] }, "2026-12", "2026-12-09").hasOwnLines).toBe(false);
  });

  test("a real budget with no spending yet has lines of its own", () => {
    const real = { ...base, lines: [line("Groceries", 85000)] };
    expect(monthEquation(real, "2026-12", "2026-12-09").hasOwnLines).toBe(true);
    expect(yearEquation(real, PLAN, "2026-12-09").hasOwnLines).toBe(true);
  });

  test("an income-only or $0 plan has no ordinary spending lines", () => {
    const only = { ...base, lines: [line("Paychecks", 500000), line("Groceries", 0)] };
    expect(monthEquation(only, "2026-12", "2026-12-09").hasOwnLines).toBe(false);
  });
});

describe("quarterly and yearly charges against the budget", () => {
  const txn = (date: string, i: number): NormalizedTxn => ({
    sourceTransactionId: `w${i}`, accountId: "checking", date, amountCents: -9000, sourceCategory: "Water", merchant: null, isTransfer: false, sourceUpdatedAt: null, payee: "Hillside Water Utility",
  }) as NormalizedTxn;
  const quarterly = detectRecurring(["2026-03-12", "2026-06-12", "2026-09-12", "2026-12-12"].map(txn), { Water: "Water" });
  const monthly = detectRecurring(["2026-06-12", "2026-07-12", "2026-08-12", "2026-09-12"].map(txn), { Water: "Water" });

  test("the series are what the tests say they are", () => {
    expect(quarterly[0]?.cadence).toBe("quarterly");
    expect(monthly[0]?.cadence).toBe("monthly");
  });

  test("a quarterly charge is covered by a yearly bill for its category, though the as-of month has no line", () => {
    expect(auditAgainstBudget(quarterly, [], [], ["Water"]).unbudgetedSeries).toHaveLength(0);
    expect(auditAgainstBudget(quarterly, [], []).unbudgetedSeries).toHaveLength(1);
  });

  test("a monthly charge is still checked on the as-of month alone (the 1f877cb rule)", () => {
    expect(auditAgainstBudget(monthly, [], [], ["Water"]).unbudgetedSeries).toHaveLength(1);
    expect(auditAgainstBudget(monthly, [], ["Water"], []).unbudgetedSeries).toHaveLength(0);
  });

  test("an unreadable budget (null) ignores the year list and leans on the fixed marks", () => {
    expect(auditAgainstBudget(quarterly, [], null, ["Water"]).unbudgetedSeries).toHaveLength(1);
    expect(auditAgainstBudget(quarterly, ["Water"], null, ["Water"]).unbudgetedSeries).toHaveLength(0);
  });

  test("lines planned across the year: a line planned only for March counts for a March charge, a $0 line never does", () => {
    const lines = [line("Auto Insurance", 0), line("Auto Insurance", 120000, "2026-03"), line("Zero", 0)];
    expect(linesPlannedInYear(lines, "2026")).toEqual(["Auto Insurance"]);
    expect(linesPlannedInYear(lines, "2027")).toEqual([]);
  });

  test("yearly bills count unless archived or without an amount; rows count only in the year", () => {
    const bills = [
      { planningCategory: "Water", amountCents: 9000, archivedAt: null },
      { planningCategory: "Old", amountCents: 5000, archivedAt: "2026-01-01" },
      { planningCategory: "Reminder", amountCents: null, archivedAt: null },
    ];
    const rows = [{ planningCategory: "Shopping", month: "2026-11", amountCents: 30000 }, { planningCategory: "Next", month: "2027-01", amountCents: 100 }];
    expect(yearlyPlannedCategories(bills, rows, "2026").sort()).toEqual(["Shopping", "Water"]);
  });
});
