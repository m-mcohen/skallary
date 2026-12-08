// src/domain/budget-income.ts -- a line's budget in one month, as the Budget screen
// shows it.
// - Paychecks reads the money in from Settings, Salary for that month: what lands in
//   the bank, the figure the Forecast uses. Before the salary starts there is none.
// - Charity is the larger of its own amount and the maaser on that month's pay, as the
//   Forecast counts it (cash-forecast.ts).
// - A planned big month adds to its line in its month only.
// - An income line other than Paychecks has a budget only when the user set one.
// Pure.
import { forecastEarners, monthIncome } from "./cash-forecast";
import { resolveMonthlyPlan } from "./budget";
import { isIncomeCategory } from "./dedup";
import { isInvestmentIncomeCategory, isSavingCategory } from "./savings";
import { addMonths, MAASER_CATEGORY } from "./scenario";
import { RUNWAY_HORIZON_MONTHS } from "./runway-projection";
import { linesAcrossPlans } from "./plans-across";
import { planForMonth } from "./plan-choice";
import type { LineSide } from "./budget-colors";
import type { BigMonth, BudgetChange, BudgetLine, Plan } from "./plan-types";
import type { SalaryAssumptions } from "./salary";
import { assumptionsUnder, type WhatIf } from "./what-if";

export const PAYCHECKS_LINE = "Paychecks";

/** Spending or income; null for a saving line, which the Budget never shows. */
export function sideOf(name: string): LineSide | null {
  if (isSavingCategory(name)) return null;
  return isIncomeCategory(name) || isInvestmentIncomeCategory(name) ? "income" : "spending";
}

export function salaryCovers(a: SalaryAssumptions, period: string): boolean {
  return [a.currentSalary, a.additionalSalary].some((s) => !!s && s.fromPeriod <= period);
}

/** The month's pay from Settings, Salary (null before any salary starts) and the maaser on it. */
export function settingsMoneyIn(a: SalaryAssumptions, period: string): { paycheckCents: number | null; maaserCents: number } {
  if (!salaryCovers(a, period)) return { paycheckCents: null, maaserCents: 0 };
  const pay = monthIncome(period, forecastEarners(a, null, period), a);
  return { paycheckCents: pay.bankCents, maaserCents: pay.maaserCents };
}

/**
 * What the charity pot still puts aside, month by month as the Forecast counts it (monthIncome),
 * for the message shown when the Charity pot extra is hidden: the first month from `thisMonth`
 * through the Forecast's last month (it projects RUNWAY_HORIZON_MONTHS months from next month)
 * in which the pot takes money, and how much. A share of pay counts only while a salary is
 * saved (or, with `whatIf`, while that what-if's salary counts, as the Forecast counts it); a set
 * amount counts with or without one. Null when no pot is saved, it is off, or it
 * takes nothing in those months. Hiding the extra changes nothing here; only switching the pot
 * itself off does (see potTakingNothing).
 */
export function potStillTakes(a: SalaryAssumptions, thisMonth: string, whatIf: WhatIf | null = null): { cents: number; fromMonth: string } | null {
  if (!a.pot || !a.pot.on) return null;
  // As cashForecast does: a what-if's salary and additional salary count from its own months.
  const earners = forecastEarners(a, whatIf, thisMonth);
  const under = assumptionsUnder(a, whatIf);
  for (let i = 0; i <= RUNWAY_HORIZON_MONTHS; i++) {
    const month = addMonths(thisMonth, i);
    const cents = monthIncome(month, earners, under).maaserCents;
    if (cents > 0) return { cents, fromMonth: month };
  }
  return null;
}

/**
 * What the Charity budget line still plans once the pot is stopped, as the Forecast reads it: each
 * month from `thisMonth` through the Forecast's last month, read from its own year's budget
 * (linesAcrossPlans). Gives the first month it plans money and how much, and, for each budget year
 * still open that plans it, the month from which a change to $0 would stop it (this month at the
 * earliest, so finished months keep their budget). Null when it plans nothing in those months or no
 * open budget year holds it. Writes nothing; the second button on the Charity pot message uses it.
 */
export function charityLineStillPlans(
  budgets: { plan: Plan; lines: BudgetLine[] }[],
  thisMonth: string,
): { cents: number; fromMonth: string; stops: { planId: string; fromMonth: string }[] } | null {
  const plans = budgets.map((b) => b.plan);
  if (plans.length === 0) return null;
  const months = Array.from({ length: RUNWAY_HORIZON_MONTHS + 1 }, (_, i) => addMonths(thisMonth, i));
  const lines = linesAcrossPlans(plans, new Map(budgets.map((b) => [b.plan.id, b.lines])), months);
  let first: { cents: number; fromMonth: string } | null = null;
  const stops = new Map<string, string>();
  for (const month of months) {
    const cents = resolveMonthlyPlan(lines, MAASER_CATEGORY, month);
    if (cents <= 0) continue;
    first ??= { cents, fromMonth: month };
    const plan = planForMonth(plans, month);
    if (!plan || plan.endDate.slice(0, 7) < thisMonth || stops.has(plan.id)) continue;
    const start = plan.startDate.slice(0, 7);
    stops.set(plan.id, start > thisMonth ? start : thisMonth);
  }
  if (!first || stops.size === 0) return null;
  return { ...first, stops: [...stops].map(([planId, fromMonth]) => ({ planId, fromMonth })) };
}

export interface LineBudget {
  /** The line's budget that month, big months included; null = no budget (shown blank). */
  cents: number | null;
  from: "budget" | "settings" | "maaser" | "none";
  /** The part of `cents` that is planned big months. */
  bigMonthCents: number;
}

export function lineBudget(
  input: { lines: BudgetLine[]; changes: BudgetChange[]; bigMonths: BigMonth[]; salary: SalaryAssumptions },
  line: string,
  side: LineSide,
  month: string,
): LineBudget {
  if (side === "income" && line === PAYCHECKS_LINE) {
    const pay = settingsMoneyIn(input.salary, month).paycheckCents;
    return pay === null ? { cents: null, from: "none", bigMonthCents: 0 } : { cents: pay, from: "settings", bigMonthCents: 0 };
  }
  const rows = input.lines.filter((l) => l.planningCategory === line);
  const bigMonthCents = side === "spending"
    ? input.bigMonths.filter((b) => b.planningCategory === line && b.month === month).reduce((s, b) => s + b.amountCents, 0)
    : 0;
  const changed = input.changes.some((c) => c.planningCategory === line);
  const cleared = side === "income" && !changed
    && rows.every((l) => (l.period === null || l.period === "") && l.amountCents === 0 && l.source !== "you");
  // Charity reads the maaser even with no budget row of its own.
  const maaser = line === MAASER_CATEGORY ? settingsMoneyIn(input.salary, month).maaserCents : 0;
  if ((rows.length === 0 || cleared) && bigMonthCents === 0 && maaser <= 0) return { cents: null, from: "none", bigMonthCents: 0 };
  let cents = rows.length === 0 ? 0 : resolveMonthlyPlan(input.lines, line, month);
  let from: LineBudget["from"] = "budget";
  if (line === MAASER_CATEGORY) {
    if (maaser > cents) {
      cents = maaser;
      from = "maaser";
    }
  }
  return { cents: cents + bigMonthCents, from, bigMonthCents };
}
