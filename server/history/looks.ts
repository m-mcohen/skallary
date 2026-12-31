// What a change is compared by: plain data read from the app's records, before and after. Nothing here
// reads the request.
import { expandedBudgetLines } from "../services/budgetChangeService.js";
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import { monthsBetween } from "../../src/domain/period.js";
import type { BigMonth, Goal, GoalAccountLink } from "../../src/domain/plan-types.js";
import type { Scenario } from "../../src/domain/scenario.js";
import type { WhatIf } from "../../src/domain/what-if.js";
import type { CategorizationLogEntry } from "../../src/domain/categorizations.js";

/** One budget line as the screens read it: its every-month amount, and the months that have their own. */
export interface LineAmounts { every: number | null; months: Record<string, number> }
export interface BudgetLook {
  plans: { id: string; name: string; months: string[] }[];
  /** By budget id, then line name. */
  lines: Record<string, Record<string, LineAmounts>>;
}

export function budgetLook(): BudgetLook {
  const plans = sqliteFinanceRepository().listPlans();
  const lines: BudgetLook["lines"] = {};
  for (const plan of plans) {
    const mine = new Map<string, LineAmounts>();
    for (const row of expandedBudgetLines(plan.id)) {
      const line = mine.get(row.planningCategory) ?? { every: null, months: {} };
      if (row.period === null) line.every = row.amountCents;
      else line.months[row.period] = row.amountCents;
      mine.set(row.planningCategory, line);
    }
    lines[plan.id] = Object.fromEntries(mine);
  }
  return {
    plans: plans.map((p) => ({ id: p.id, name: p.name, months: monthsBetween(p.startDate.slice(0, 7), p.endDate.slice(0, 7)) })),
    lines,
  };
}

export const planName = (id: string): string | null => sqliteFinanceRepository().getPlan(id)?.name ?? null;

export const bigMonthLook = (id: string): BigMonth | null => sqliteFinanceRepository().getBigMonth(Number(id));

export const monthNoteLook = (planId: string, line: string, month: string): string | null =>
  sqliteFinanceRepository().listMonthNotes(planId).find((n) => n.planningCategory === line && n.month === month)?.note ?? null;

export const filingLook = (id: number): CategorizationLogEntry | null => sqliteFinanceRepository().getCategorizationLog(id);

export const scenarioLook = (id: string): Scenario | null => sqliteFinanceRepository().getScenario(id);

export function whatIfLook(id: string): { name: string; whatIf: WhatIf | null } | null {
  const scenario = scenarioLook(id);
  return scenario ? { name: scenario.name, whatIf: sqliteFinanceRepository().getWhatIf(id) } : null;
}

export const goalLook = (id: string): Goal | null => sqliteFinanceRepository().listGoals().find((g) => g.id === id) ?? null;

export const goalLinksLook = (id: string): GoalAccountLink[] =>
  sqliteFinanceRepository().listGoalAccountLinks().filter((l) => l.goalId === id);
