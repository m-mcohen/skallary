// src/domain/goal-templates.ts -- what three goal templates suggest. Emergency fund: six months of
// the every-month spending budget. Down payment: 20% of the home price. Retirement: retirement
// accounts only. Every suggestion is a starting point the person can change; the dialog never
// puts one over a number they typed. Vacation, Wedding, Car and Education suggest a name only.
//
// Pure.
import { canTakeGoalCost } from "./goal-cost";
import type { BudgetLine, GoalType } from "./plan-types";
import { isRetirementByNameOrType } from "./runway";
import type { Account } from "./types";

/** Months of spending an emergency fund covers. */
export const EMERGENCY_FUND_MONTHS = 6;
/** The share of the home price a down payment starts at. */
export const DOWN_PAYMENT_SHARE = 0.2;

/**
 * The every-month spending budget: each spending line's usual amount. Left out: income and
 * investment income, saving lines, one-month amounts (a dated row, a big month), and rows made
 * from a budget change when the budget is read, such as a started goal's cost.
 */
export function everyMonthSpendingBudgetCents(lines: BudgetLine[]): number {
  let total = 0;
  for (const l of lines) {
    if (l.period !== null && l.period !== "") continue;
    if (l.origin === "change") continue;
    if (!canTakeGoalCost(l.planningCategory)) continue;
    total += l.amountCents;
  }
  return total;
}

/** Six months of the every-month spending budget; 0 with no budget. */
export function emergencyFundTargetCents(lines: BudgetLine[]): number {
  return everyMonthSpendingBudgetCents(lines) * EMERGENCY_FUND_MONTHS;
}

/** 20% of the home price, to the cent. */
export function downPaymentTargetCents(homePriceCents: number): number {
  return Math.round(homePriceCents * DOWN_PAYMENT_SHARE);
}

/** The accounts a goal of this type offers to link: retirement accounts for Retirement, else every one. */
export function accountsForGoal(goalType: GoalType, accounts: Account[]): Account[] {
  return goalType === "retirement" ? accounts.filter(isRetirementByNameOrType) : accounts;
}
