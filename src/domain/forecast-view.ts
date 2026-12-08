// src/domain/forecast-view.ts -- the Forecast screen as numbers, shared by the screen
// (src/ui/RunwayOverview.tsx) and `skl forecast` / `skl runway` (GET /api/forecast), so the two
// cannot drift. Given what the screen reads (each plan's budget lines and extras, Settings,
// Salary, the goals, the what-if that is on, and today's Drawable), it projects
// RUNWAY_HORIZON_MONTHS months from next month with cashForecast and walks them with
// computeRunway. Pure: the as-of date is passed in.
import { cashForecast, forecastEarners, type CashForecastMonth, type ForecastEarners } from "./cash-forecast";
import { computeRunway } from "./runway";
import { isIncomeCategory } from "./dedup";
import { RUNWAY_HORIZON_MONTHS } from "./runway-projection";
import { addMonths, applyScenarioToLines, scenarioOverlays, type Scenario } from "./scenario";
import { linesAcrossPlans } from "./plans-across";
import type { WhatIf } from "./what-if";
import type { SalaryAssumptions } from "./salary";
import type { BigMonth, BudgetLine, Goal, Plan, RunwayResult } from "./plan-types";
import { potStillTakes } from "./budget-income";
import { potLabel } from "./charity-pot";
import { formatCents } from "./money";
import { formatPeriodLabel } from "./period";

/** Where the forecast's money in comes from, for the line under the heading. */
export interface IncomeNote {
  /** Nothing is coming in at all: no salary of any kind and no income line. */
  none: boolean;
  /** Money in once every salary has started (the last month that starts one, or the first month). */
  monthlyCents: number;
  fromPeriod: string;
  source: string;
}

export function incomeNote(earners: ForecastEarners, months: { period: string; incomeCents: number }[], whatIfSalary: boolean): IncomeNote {
  const starts = [earners.main?.fromPeriod, earners.other?.fromPeriod].filter((p): p is string => !!p);
  const first = months[0]?.period ?? "";
  const last = months[months.length - 1]?.period ?? first;
  const latest = starts.reduce((m, p) => (p > m ? p : m), first);
  const at = latest > last ? last : latest;
  const month = months.find((m) => m.period === at) ?? months[0];
  const parts = [earners.main ? (whatIfSalary ? "this what-if's salary" : "your current salary") : null, earners.other ? "the additional salary" : null].filter(Boolean);
  return {
    none: months.every((m) => m.incomeCents === 0),
    monthlyCents: month?.incomeCents ?? 0,
    fromPeriod: at,
    source: parts.length > 0 ? parts.join(" and ") : "the budget's income lines",
  };
}

export interface ForecastViewInput {
  /** The budget year the screen projects from (the app's selected one). */
  plan: Plan;
  /** Every budget year read, the selected one among them; one entry when only one could be read. */
  plans: Plan[];
  /** Each read plan's budget lines (changes as one-month rows) and its big months. */
  reads: Map<string, { lines: BudgetLine[]; bigMonths: BigMonth[] }>;
  asOfDate: string;
  assumptions: SalaryAssumptions;
  /** The scenario laid over the plan (the top bar's), if any. */
  scenario?: Scenario | null;
  /** The what-if behind `scenario`, when it is one. */
  whatIf?: WhatIf | null;
  goals?: Goal[];
  startingLiquidCents: number;
}

export interface ForecastView {
  months: CashForecastMonth[];
  runway: RunwayResult;
  /** The same costs with no money coming in: the "If no money came in" line. */
  safety: RunwayResult;
  income: IncomeNote;
  /** Average change in Drawable per future month; null with no months. */
  avgMonthlyNetCents: number | null;
  /** The what-if counted, when one is on. */
  activeWhatIf: WhatIf | null;
  /**
   * True when the real budget has no costs at all over the forecast's months (no spending line
   * with an amount, no big month): the runway would read as cash-flow positive only because
   * nothing is budgeted to go out, so the screen says the budget is empty instead.
   */
  budgetEmpty: boolean;
  /**
   * With an empty budget, what the charity pot still puts aside in the forecast's months (the
   * first month it takes money, and how much), as the Forecast counts it; null when the budget
   * is not empty or the pot takes nothing in those months.
   */
  emptyBudgetPot: EmptyBudgetPot | null;
  /**
   * With an empty budget and a what-if on, the what-if's own costs in the forecast's months (the
   * first month they take money, and how much); null when the budget is not empty or it adds none.
   */
  emptyBudgetWhatIf: EmptyBudgetWhatIf | null;
}

export interface EmptyBudgetPot {
  name: string;
  cents: number;
  fromPeriod: string;
}

/** With an empty budget, the what-if's own costs: its name, and the first forecast month they take money and how much. */
export interface EmptyBudgetWhatIf {
  name: string;
  cents: number;
  fromPeriod: string;
}

/**
 * What the Forecast says about an empty budget, shared by the screen and skl forecast / skl runway.
 * It names everything the runway counts: the pot's money, the what-if's own costs, or both. With
 * nothing going out it has no runway to work out. When what goes out runs Drawable down to zero, it
 * says the month it does.
 */
export function emptyBudgetWords(pot: EmptyBudgetPot | null, firstPeriod: string | null, crossZeroPeriod: string | null, whatIf: EmptyBudgetWhatIf | null = null): string {
  if (!pot && !whatIf) return "Your budget is empty, so nothing is planned to go out and there is no runway to work out yet.";
  const parts: string[] = [];
  if (pot) {
    const starts = firstPeriod !== null && pot.fromPeriod > firstPeriod ? ` starting ${formatPeriodLabel(pot.fromPeriod)}` : "";
    parts.push(`${pot.name} still puts ${formatCents(pot.cents)} a month aside${starts}`);
  }
  if (whatIf) parts.push(`the what-if "${whatIf.name}" adds its own costs, starting with ${formatCents(whatIf.cents)} in ${formatPeriodLabel(whatIf.fromPeriod)}`);
  const head = `Your budget is empty, but ${parts.join(", and ")}.`;
  return crossZeroPeriod !== null
    ? `${head} Counting only ${parts.length > 1 ? "those" : "that"}, Drawable crosses zero in ${formatPeriodLabel(crossZeroPeriod)}.`
    : `${head} There is no runway to work out until the rest of your spending is budgeted.`;
}

/** Whether the budget has no cost with an amount in any of these months, big months included. */
export function budgetHasNoCosts(lines: readonly BudgetLine[], bigMonths: readonly BigMonth[], months: readonly string[]): boolean {
  const inHorizon = (l: BudgetLine) => l.period === null || l.period === "" || months.includes(l.period);
  return !lines.some((l) => !isIncomeCategory(l.planningCategory) && l.amountCents !== 0 && inHorizon(l))
    && !bigMonths.some((b) => b.amountCents !== 0 && months.includes(b.month));
}

export function forecastView(input: ForecastViewInput): ForecastView {
  const { plan, asOfDate, assumptions, scenario = null, whatIf = null, goals = [], startingLiquidCents } = input;
  const others = input.plans.length > 1 ? input.plans : [plan];
  const horizon = Array.from({ length: RUNWAY_HORIZON_MONTHS }, (_, i) => addMonths(asOfDate.slice(0, 7), i + 1));
  const own = input.reads.get(plan.id) ?? input.reads.get(others[0].id)!;
  // With more than one plan, each future month reads its own year's plan (linesAcrossPlans).
  const budgetLines = others.length > 1 ? linesAcrossPlans(others, new Map(others.map((p) => [p.id, input.reads.get(p.id)!.lines])), horizon) : own.lines;
  const bigMonths = others.flatMap((p) => input.reads.get(p.id)?.bigMonths ?? []);
  // A what-if moves the salary, the additional salary and the costs; an older scenario that is
  // not a what-if still lays its changes over the lines.
  const activeWhatIf = scenario && whatIf && whatIf.scenarioId === scenario.id ? whatIf : null;
  const lines = !activeWhatIf && scenarioOverlays(scenario) ? applyScenarioToLines(budgetLines, scenario, horizon) : budgetLines;
  // Planned big months are on the real budget, so they are paid under Real numbers and under a what-if alike.
  const forecastInput = { budgetLines: lines, asOfDate, assumptions, whatIf: activeWhatIf, goals, bigMonths };
  const months = cashForecast(forecastInput);
  const runway = computeRunway(startingLiquidCents, months);
  const noIncomeMonths = cashForecast({ ...forecastInput, noIncome: true });
  const safety = computeRunway(startingLiquidCents, noIncomeMonths);
  const earners = forecastEarners(assumptions, activeWhatIf, addMonths(asOfDate.slice(0, 7), 1));
  const last = runway.liquidByMonth[runway.liquidByMonth.length - 1];
  const budgetEmpty = budgetHasNoCosts(budgetLines, bigMonths, horizon);
  // The pot's month as the Forecast counts it (monthIncome), within the forecast's own months,
  // with the what-if that is on (its salary can be the only pay a share of pay is taken from).
  const takes = budgetEmpty ? potStillTakes(assumptions, horizon[0], activeWhatIf) : null;
  const emptyBudgetPot = takes && horizon.includes(takes.fromMonth) ? { name: potLabel(assumptions.pot), cents: takes.cents, fromPeriod: takes.fromMonth } : null;
  // With no budgeted costs and no pay, what goes out is the what-if's own costs alone.
  const whatIfCost = budgetEmpty && activeWhatIf && scenario ? noIncomeMonths.find((m) => m.costCents > 0) : undefined;
  const emptyBudgetWhatIf = whatIfCost && scenario ? { name: scenario.name, cents: whatIfCost.costCents, fromPeriod: whatIfCost.period } : null;
  return {
    months,
    runway,
    safety,
    income: incomeNote(earners, months, !!activeWhatIf && activeWhatIf.salaryGrossAnnualCents !== null),
    avgMonthlyNetCents: last ? Math.round((last.cents - runway.startingLiquidCents) / runway.liquidByMonth.length) : null,
    activeWhatIf,
    budgetEmpty,
    emptyBudgetPot,
    emptyBudgetWhatIf,
  };
}
