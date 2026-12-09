// tests/domain/goal-templates.test.ts -- what the Emergency fund, Down payment and Retirement templates
// suggest, worked by hand. Values invented.
import { expect, test } from "vitest";
import { accountsForGoal, downPaymentTargetCents, emergencyFundTargetCents, everyMonthSpendingBudgetCents } from "../../src/domain/goal-templates";
import { expandChanges } from "../../src/domain/budget-changes";
import type { BudgetChange, BudgetLine } from "../../src/domain/plan-types";
import type { Account } from "../../src/domain/types";

const line = (planningCategory: string, amountCents: number, extra: Partial<BudgetLine> = {}): BudgetLine => ({ planId: "p", planningCategory, period: null, amountCents, ...extra });

/** Every-month spending lines adding up to `total`: Rent 60%, Groceries 30%, Phone 10%. */
function everyMonthExpenseLines(total: number): BudgetLine[] {
  return [line("Rent", total * 0.6), line("Groceries", total * 0.3), line("Phone", total * 0.1)];
}

test("the three templates' suggestions", () => {
  const accounts: Account[] = [
    { id: "checking", name: "Checking", type: "checking", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
    { id: "retirement", name: "Invented 401k", type: "401k", institution: null, currency: "USD", isOwned: true, includeInSpend: false, owner: "me" },
    { id: "savings", name: "Savings", type: "savings", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
  ];
  expect(emergencyFundTargetCents(everyMonthExpenseLines(300_000), [], "2026-12")).toBe(1_800_000);
  expect(downPaymentTargetCents(40_000_000)).toBe(8_000_000);
  expect(accountsForGoal("retirement", accounts).map((a) => a.id)).toEqual(["retirement"]);
  expect(accountsForGoal("emergency_fund", accounts).map((a) => a.id)).toEqual(["checking", "retirement", "savings"]);
});

test("the emergency fund counts only the every-month spending budget", () => {
  const lines = [
    ...everyMonthExpenseLines(300_000),
    line("Paychecks", 900_000), // income
    line("Interest", 1_000), // investment income
    line("Investing", 50_000), // a saving line
    line("Dividends", 2_000), // investment income
    line("Groceries", 99_000, { period: "2026-11" }), // a one-month amount
    line("Home repair", 77_000, { period: "2026-11", origin: "change" }), // a change row for another month
  ];
  expect(everyMonthSpendingBudgetCents(lines, [], "2026-12")).toBe(300_000);
  expect(emergencyFundTargetCents(lines, [], "2026-12")).toBe(1_800_000);
  expect(emergencyFundTargetCents([], [], "2026-12")).toBe(0);
});

const change = (cat: string, fromMonth: string, amountCents: number): BudgetChange =>
  ({ id: 1, planId: "p", planningCategory: cat, fromMonth, amountCents, reason: "changed", goalId: null, createdAt: "" });

test("the emergency fund follows a budget change in force this month", () => {
  // Rent goes from 1,000.00 to 1,500.00 from October on, with no end.
  const changes = [change("Rent", "2026-10", 150_000)];
  const lines = expandChanges([line("Rent", 100_000)], changes, "2027-12");
  expect(everyMonthSpendingBudgetCents(lines, changes, "2026-12")).toBe(150_000);
  expect(emergencyFundTargetCents(lines, changes, "2026-12")).toBe(900_000);
  // Before the change, the old amount.
  expect(emergencyFundTargetCents(lines, changes, "2026-09")).toBe(600_000);
});

test("a one-month amount never hides a budget change: the base is the usual amount for the month", () => {
  // Rent 1,000.00, then 1,500.00 from October on with no end; December alone is set to 900.00.
  const changes = [change("Rent", "2026-10", 150_000)];
  const lines = expandChanges([line("Rent", 100_000), line("Rent", 90_000, { period: "2026-12" })], changes, "2027-12");
  expect(emergencyFundTargetCents(lines, changes, "2026-12")).toBe(900_000);
  // A month with no one-month amount: the same.
  expect(emergencyFundTargetCents(lines, changes, "2027-01")).toBe(900_000);
});

test("a down payment rounds to the cent", () => {
  expect(downPaymentTargetCents(33_333_333)).toBe(6_666_667);
});
