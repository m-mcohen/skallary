// server/services/answersService.ts -- read-only answers for skl: GET /api/forecast (the Forecast
// screen) and GET /api/what-if-check (the What if screen). Each reads exactly what its screen
// reads, from the same services its routes use, and lets the shared domain code
// (forecastView, whatIfView) do the figuring, so the command and the screen agree. Nothing here
// writes, and nothing turns a what-if on.
import * as readService from "./readService.js";
import { budgetChangeService } from "./budgetChangeService.js";
import { getLifestyleGroupsStored } from "./settingsService.js";
import { localDateIso } from "../../src/domain/period.js";
import { currentPlan } from "../../src/domain/plan-choice.js";
import { drawableLiquidCents } from "../../src/domain/runway.js";
import { RUNWAY_HORIZON_MONTHS } from "../../src/domain/runway-projection.js";
import { DEFAULT_SALARY_ASSUMPTIONS, type SalaryAssumptions } from "../../src/domain/salary.js";
import { forecastView } from "../../src/domain/forecast-view.js";
import { whatIfInputs, whatIfView } from "../../src/domain/what-if-view.js";
import { closestNames, SpendingRefused as Refused } from "../../src/domain/spending-report.js";
import type { Goal, Plan } from "../../src/domain/plan-types.js";
import type { Scenario } from "../../src/domain/scenario.js";
import type { WhatIf } from "../../src/domain/what-if.js";

export { Refused };

const NO_BUDGET = "No budget year in the app yet. Open Budget and choose Set up budget first.";

/** The budget year the app opens on: the one holding this month (App's currentPlan). */
function appPlan(today: string): Plan {
  const plan = currentPlan(readService.listPlans(), today);
  if (!plan) throw new Refused(NO_BUDGET);
  return plan;
}

// Each read the screens tolerate is tolerated the same way here.
const salary = (): SalaryAssumptions => {
  try {
    return readService.getSalarySettings();
  } catch {
    return DEFAULT_SALARY_ASSUMPTIONS;
  }
};
const orEmpty = <T>(read: () => T[]): T[] => {
  try {
    return read();
  } catch {
    return [];
  }
};

/** A what-if of the plan by name, in any case; refused with the closest names. */
function whatIfNamed(plan: Plan, name: string): { scenario: Scenario; whatIf: WhatIf } {
  const whatIfs = readService.listWhatIfs(plan.id);
  const ids = new Set(whatIfs.map((w) => w.scenarioId));
  // Only rows that carry a what-if are offered, as on the What if screen and in the top bar.
  const scenarios = readService.listScenarios(plan.id).filter((s) => ids.has(s.id));
  const asked = name.trim();
  const scenario = scenarios.find((s) => s.name.toLowerCase() === asked.toLowerCase());
  if (!scenario) {
    if (scenarios.length === 0) throw new Refused(`No what-ifs in ${plan.name} yet. Add one on the What if screen or with skl what-if add.`, 404);
    throw new Refused(`No what-if named "${asked}". The closest: ${closestNames(asked, scenarios.map((s) => s.name)).join(", ")}.`, 404);
  }
  return { scenario, whatIf: whatIfs.find((w) => w.scenarioId === scenario.id)! };
}

export function forecastReport(query: { whatIf?: unknown }, now: () => Date = () => new Date()) {
  const today = localDateIso(now());
  const plan = appPlan(today);
  // The Forecast screen's reads: accounts and balances for Drawable; the plan, every plan, and
  // each one's budget lines and extras; Settings, Salary and the goals from the app's plan state.
  const balances = readService.getAccountBalances();
  if (balances.length === 0) throw new Refused("No account balances synced yet. Sync account balances to compute Drawable and project a runway.");
  const startingLiquidCents = drawableLiquidCents(readService.getAccounts(), balances);
  const all = readService.listPlans();
  const plans = all.length > 1 ? all : [plan];
  const extras = budgetChangeService(now);
  const reads = new Map(plans.map((p) => [p.id, { lines: readService.getBudgetLines(p.id), bigMonths: extras.extras(p.id).bigMonths }]));
  const goals: Goal[] = orEmpty(() => readService.listGoals());
  const chosen = typeof query.whatIf === "string" && query.whatIf.trim() ? whatIfNamed(plan, query.whatIf) : null;
  const view = forecastView({ plan, plans, reads, asOfDate: today, assumptions: salary(), scenario: chosen?.scenario ?? null, whatIf: chosen?.whatIf ?? null, goals, startingLiquidCents });
  return {
    budgetYear: { id: plan.id, name: plan.name },
    asOfDate: today,
    whatIf: chosen ? { id: chosen.scenario.id, name: chosen.scenario.name } : null,
    horizonMonths: RUNWAY_HORIZON_MONTHS,
    drawableCents: startingLiquidCents,
    months: view.months.map((m, i) => ({ ...m, drawableCents: view.runway.liquidByMonth[i].cents })),
    runway: { runwayMonths: view.runway.runwayMonths, crossZeroPeriod: view.runway.crossZeroPeriod },
    noIncomeRunwayMonths: view.safety.runwayMonths,
    avgMonthlyNetCents: view.avgMonthlyNetCents,
    income: view.income,
    budgetEmpty: view.budgetEmpty,
    emptyBudgetPot: view.emptyBudgetPot,
    emptyBudgetWhatIf: view.emptyBudgetWhatIf,
  };
}

export function whatIfCheck(query: { name?: unknown }, now: () => Date = () => new Date()) {
  const today = localDateIso(now());
  if (typeof query.name !== "string" || !query.name.trim()) throw new Refused("Name the what-if to check, as the What if screen shows it.");
  const plan = appPlan(today);
  const { scenario, whatIf } = whatIfNamed(plan, query.name);
  // The What if screen's reads: budget lines, Settings, Salary, the goals, the accounts, their
  // balances, the goal links, the transactions and the lifestyle groups.
  const inputs = whatIfInputs({
    lines: readService.getBudgetLines(plan.id),
    assumptions: salary(),
    goals: orEmpty(() => readService.listGoals()),
    accounts: orEmpty(() => readService.getAccounts()),
    balances: orEmpty(() => readService.getAccountBalances()),
    links: orEmpty(() => readService.listGoalAccountLinks()),
    txns: orEmpty(() => readService.getTransactions()),
    savedGroups: (() => { try { return getLifestyleGroupsStored(); } catch { return null; } })(),
  }, today);
  const view = whatIfView(whatIf, inputs, today);
  const l = view.ladder;
  return {
    budgetYear: { id: plan.id, name: plan.name },
    asOfDate: today,
    whatIf: { id: scenario.id, name: scenario.name },
    pricedMonth: view.nextMonth,
    taxSetUpNeeded: view.taxSetUpNeeded,
    verdict: view.taxSetUpNeeded || !view.verdict ? null : {
      text: view.verdict.text,
      covered: view.verdict.figures.covered,
      salaryCents: view.verdict.figures.grossAnnualCents,
      whose: view.verdict.whose,
      leftOverMonthlyCents: view.verdict.figures.leftOverMonthlyCents,
      shortMonthlyCents: view.verdict.figures.shortMonthlyCents,
      notCovered: view.verdict.figures.notCovered,
    },
    salaryNeeded: view.taxSetUpNeeded ? null : {
      toLiveCents: l.salaryToLiveCents,
      takeHomeToLiveCents: l.takeHomeToLiveCents,
      toLiveAndHitGoalsCents: l.salaryToLiveAndHitGoalsCents,
      takeHomeToLiveAndHitGoalsCents: l.takeHomeToLiveAndHitGoalsCents,
    },
    ladder: view.taxSetUpNeeded ? [] : l.rungs.map((r) => ({ label: r.label, monthlyCents: r.monthlyCents, salaryAfterCents: r.salaryAfterCents, salaryAddedCents: r.salaryAddedCents, takeHomeAfterCents: r.takeHomeAfterCents })),
    rows: view.list.map((r) => ({ position: r.position, on: r.on, kind: r.kind, label: r.label, monthlyCents: r.monthlyCents })),
    budgetBeforeCents: view.budgetBeforeCents,
    runway: { runwayMonths: view.runway.runwayMonths, crossZeroPeriod: view.runway.crossZeroPeriod },
    horizonMonths: RUNWAY_HORIZON_MONTHS,
  };
}
