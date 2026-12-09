// tests/domain/goal-templates.test.ts -- what the Emergency fund, Down payment and Retirement templates
// suggest, worked by hand. Values invented.
import { expect, test } from "vitest";
import { accountsForGoal, downPaymentTargetCents, emergencyFundTargetCents, everyMonthSpendingBudgetCents } from "../../src/domain/goal-templates";
import type { BudgetLine } from "../../src/domain/plan-types";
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
  expect(emergencyFundTargetCents(everyMonthExpenseLines(300_000))).toBe(1_800_000);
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
    line("Home repair", 77_000, { period: "2026-11", origin: "change" }), // a row made from a budget change
    line("Car payment", 40_000, { origin: "change" }), // a started goal's cost, read from a budget change
  ];
  expect(everyMonthSpendingBudgetCents(lines)).toBe(300_000);
  expect(emergencyFundTargetCents(lines)).toBe(1_800_000);
  expect(emergencyFundTargetCents([])).toBe(0);
});

test("a down payment rounds to the cent", () => {
  expect(downPaymentTargetCents(33_333_333)).toBe(6_666_667);
});
