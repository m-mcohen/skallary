// src/domain/charity-line.ts -- "Also stop planning $X a month for Charity": what the Charity budget
// line plans of its own from this month on, and the change that makes it plan nothing, in every
// budget year still open. Shared by the server's one-transaction write (budgetChangeService) and the
// amount on the button, so the two cannot drift. Pure: this month is passed in.
//
// A year whose start is this month or later gets a usual amount of $0 (its own changes cleared). The
// year holding this month gets a change to $0 from this month, so finished months keep their budget.
// Either way its one-month amounts from that month on are cleared. Finished years are not touched.
// Goal additions and big months are the household's own records and are kept; what they still add
// afterwards is worked out (charityStillPlanned) so the screen can say so.
import { resolveMonthlyPlan } from "./budget";
import { expandChanges } from "./budget-changes";
import { planForMonth } from "./plan-choice";
import { addMonths, MAASER_CATEGORY } from "./scenario";
import type { BigMonth, BudgetChange, BudgetLine, Plan } from "./plan-types";

/** One budget year as stored: lines (one-month rows included) and changes, yearly shares already taken out, and its big months. */
export interface CharityBudget {
  plan: Plan;
  lines: BudgetLine[];
  changes: BudgetChange[];
  bigMonths: BigMonth[];
}

export interface CharityYearStop {
  planId: string;
  /** The first month the year's line is changed: its start, or this month in the year holding it. */
  fromMonth: string;
  /** True when the whole year is from this month on: its usual amount becomes $0. */
  wholeYear: boolean;
  /** Its one-month amounts from fromMonth on, cleared. */
  clearMonths: string[];
}

export interface CharityStillPlanned {
  /** What goals still add to the line: the first month from this month on with money, and how much. */
  goals: { cents: number; fromMonth: string } | null;
  /** Big months on Charity from this month on, which still count. */
  bigMonths: number;
}

export interface CharityLineStop {
  /** What the stop takes off the line: the first month it plans money of its own, and how much. */
  cents: number;
  centsFrom: string;
  /** The first month the line plans nothing of its own afterwards (the earliest year changed). */
  fromMonth: string;
  years: CharityYearStop[];
  /** What still counts on Charity once it is stopped. */
  after: CharityStillPlanned;
}

const isCharity = (name: string) => name === MAASER_CATEGORY;
const open = (plan: Plan, thisMonth: string) => plan.endDate.slice(0, 7) >= thisMonth;
const sorted = (budgets: CharityBudget[]) => [...budgets].sort((a, b) => a.plan.startDate.localeCompare(b.plan.startDate));

/** Whether any budget year still open has a Charity line: a row or a change of its own. */
export function hasOpenCharityLine(budgets: CharityBudget[], thisMonth: string): boolean {
  return budgets.some((b) => open(b.plan, thisMonth)
    && (b.lines.some((l) => isCharity(l.planningCategory)) || b.changes.some((c) => isCharity(c.planningCategory))));
}

/** The Charity line month by month from this month through the last open year's end, as the Budget and Forecast read it (big months apart). */
function lineByMonth(budgets: CharityBudget[], thisMonth: string): { month: string; planId: string; cents: number }[] {
  const plans = budgets.map((b) => b.plan);
  const last = plans.filter((p) => open(p, thisMonth)).map((p) => p.endDate.slice(0, 7)).sort().pop();
  if (!last) return [];
  const expanded = new Map(budgets.map((b) => [b.plan.id, expandChanges(b.lines, b.changes, b.plan.endDate.slice(0, 7))]));
  const out: { month: string; planId: string; cents: number }[] = [];
  for (let month = thisMonth; month <= last; month = addMonths(month, 1)) {
    const plan = planForMonth(plans, month);
    if (!plan) continue;
    out.push({ month, planId: plan.id, cents: resolveMonthlyPlan(expanded.get(plan.id) ?? [], MAASER_CATEGORY, month) });
  }
  return out;
}

/** What still counts on Charity from this month on: goal additions and big months. */
export function charityStillPlanned(budgets: CharityBudget[], thisMonth: string): CharityStillPlanned {
  const first = lineByMonth(budgets, thisMonth).find((m) => m.cents > 0);
  const bigMonths = budgets.filter((b) => open(b.plan, thisMonth))
    .flatMap((b) => b.bigMonths).filter((m) => isCharity(m.planningCategory) && m.month >= thisMonth && m.amountCents !== 0).length;
  return { goals: first ? { cents: first.cents, fromMonth: first.month } : null, bigMonths };
}

/** The year as it reads once the stop is written: what the server's write does, done to the records in memory. */
export function stoppedYear(b: CharityBudget, stop: CharityYearStop): CharityBudget {
  const clear = new Set(stop.clearMonths);
  const lines = b.lines.filter((l) => !(isCharity(l.planningCategory) && l.period !== null && clear.has(l.period)));
  if (stop.wholeYear) {
    const usual = lines.filter((l) => !(isCharity(l.planningCategory) && l.period === null));
    return {
      ...b,
      lines: [...usual, { planId: b.plan.id, planningCategory: MAASER_CATEGORY, period: null, amountCents: 0, source: "you" }],
      changes: b.changes.filter((c) => !(isCharity(c.planningCategory) && c.reason === "changed")),
    };
  }
  const kept = b.changes.filter((c) => !(isCharity(c.planningCategory) && c.reason === "changed" && c.fromMonth >= stop.fromMonth));
  const zero: BudgetChange = { id: -1, planId: b.plan.id, planningCategory: MAASER_CATEGORY, fromMonth: stop.fromMonth, amountCents: 0, reason: "changed", goalId: null, createdAt: "" };
  return { ...b, lines, changes: [...kept, zero] };
}

/**
 * What "Also stop planning $X a month for Charity" would do, or null when the line plans nothing of
 * its own from this month on (nothing to stop). The amount is what the stop takes off in the first
 * month it changes anything; years whose line already plans nothing of its own are left alone.
 */
export function charityLineStop(budgets: CharityBudget[], thisMonth: string): CharityLineStop | null {
  const all = sorted(budgets);
  const candidates = all.filter((b) => open(b.plan, thisMonth) && hasOpenCharityLine([b], thisMonth)).map((b) => {
    const start = b.plan.startDate.slice(0, 7);
    const fromMonth = start > thisMonth ? start : thisMonth;
    const clearMonths = b.lines.filter((l) => isCharity(l.planningCategory) && l.period !== null && l.period >= fromMonth).map((l) => l.period as string);
    return { budget: b, stop: { planId: b.plan.id, fromMonth, wholeYear: start >= thisMonth, clearMonths } };
  });
  const after = all.map((b) => {
    const c = candidates.find((x) => x.budget.plan.id === b.plan.id);
    return c ? stoppedYear(b, c.stop) : b;
  });
  const before = lineByMonth(all, thisMonth);
  const then = new Map(lineByMonth(after, thisMonth).map((m) => [m.month, m.cents]));
  const changed = before.filter((m) => m.cents - (then.get(m.month) ?? 0) > 0);
  if (changed.length === 0) return null;
  const years = candidates.filter((c) => changed.some((m) => m.planId === c.stop.planId)).map((c) => c.stop);
  // Only the years that change are written; the others read as they are.
  const written = all.map((b) => {
    const y = years.find((s) => s.planId === b.plan.id);
    return y ? stoppedYear(b, y) : b;
  });
  const first = changed[0];
  return {
    cents: first.cents - (then.get(first.month) ?? 0),
    centsFrom: first.month,
    fromMonth: years.map((y) => y.fromMonth).sort()[0],
    years,
    after: charityStillPlanned(written, thisMonth),
  };
}
