// src/domain/goal-templates.ts -- what three goal templates suggest. Emergency fund: six months of
// the every-month spending budget. Down payment: 20% of the home price. Retirement: retirement
// accounts only. Every suggestion is a starting point the person can change; the dialog never
// puts one over a number they typed. Vacation, Wedding, Car and Education suggest a name only.
//
// Pure.
import { recurringMonthLines } from "./budget-changes";
import { canTakeGoalCost } from "./goal-cost";
import type { BudgetChange, BudgetLine, GoalType } from "./plan-types";
import { isRetirementByNameOrType } from "./runway";
import type { Account } from "./types";

/** Months of spending an emergency fund covers. */
export const EMERGENCY_FUND_MONTHS = 6;
/** The share of the home price a down payment starts at. */
export const DOWN_PAYMENT_SHARE = 0.2;

/**
 * The every-month spending budget in `month` (YYYY-MM): each spending line's usual recurring
 * amount that month (recurringMonthLines), so a budget change in force then counts and a
 * one-month amount (a dated row, a big month) does not, even in a month it covers. Left out:
 * income, investment income and saving lines.
 */
export function everyMonthSpendingBudgetCents(lines: BudgetLine[], changes: BudgetChange[], month: string): number {
  let total = 0;
  for (const l of recurringMonthLines(lines, changes, month)) {
    if (!canTakeGoalCost(l.planningCategory)) continue;
    total += l.amountCents;
  }
  return total;
}

/** Six months of the every-month spending budget in `month`; 0 with no budget. */
export function emergencyFundTargetCents(lines: BudgetLine[], changes: BudgetChange[], month: string): number {
  return everyMonthSpendingBudgetCents(lines, changes, month) * EMERGENCY_FUND_MONTHS;
}

/** 20% of the home price, to the cent. */
export function downPaymentTargetCents(homePriceCents: number): number {
  return Math.round(homePriceCents * DOWN_PAYMENT_SHARE);
}

/** The accounts a goal of this type offers to link: retirement accounts for Retirement, else every one. */
export function accountsForGoal(goalType: GoalType, accounts: Account[]): Account[] {
  return goalType === "retirement" ? accounts.filter(isRetirementByNameOrType) : accounts;
}
