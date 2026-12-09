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
  /** The line's own amount (goal additions apart) in the first month from this month on it plans money of its own, and that month. */
  cents: number;
  centsFrom: string;
  /** The first month the line plans nothing of its own afterwards (the earliest year changed). */
  fromMonth: string;
  years: CharityYearStop[];
  /** What still counts on Charity once it is stopped. */
  after: CharityStillPlanned;
  /** Changes whenever anything the stop would change changes, in any year: sent back with the stop. */
  token: string;
}

/** The answer when no open budget year has a Charity line: nothing to stop. Shared so the screen can tell it from a failed read. */
export const NO_CHARITY_LINE = "There is no Charity line in this year's budget or a later one, so there is nothing to stop.";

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

/** The line's own amount each month of a year from `from` on: one-month amounts and its own changes, goal additions left out. */
function ownByMonth(b: CharityBudget, from: string): { month: string; cents: number }[] {
  const end = b.plan.endDate.slice(0, 7);
  const own = expandChanges(b.lines, b.changes.filter((c) => c.reason === "changed"), end);
  const out: { month: string; cents: number }[] = [];
  for (let month = from; month <= end; month = addMonths(month, 1)) out.push({ month, cents: resolveMonthlyPlan(own, MAASER_CATEGORY, month) });
  return out;
}

/** A short fingerprint of text (two 32-bit FNV-1a passes), so the stop can tell whether anything it would change has changed. */
function fingerprint(text: string): string {
  const pass = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, "0");
  };
  return pass(0x811c9dc5) + pass(0x050c5d1f);
}

/**
 * What "Also stop planning $X a month for Charity" would do, or null when the line plans no money of
 * its own from this month on (nothing to stop). A year is changed when it has something of its own to
 * stop from this month on: an amount above $0 in any month, or any one-month amount (cleared even when
 * clearing it lets a goal addition show again). The amount is the line's own in the first month it
 * plans money of its own. The token covers everything the stop would change, every year, so a stop
 * sent after any of it changed is refused.
 */
export function charityLineStop(budgets: CharityBudget[], thisMonth: string): CharityLineStop | null {
  const all = sorted(budgets);
  const candidates = all.filter((b) => open(b.plan, thisMonth) && hasOpenCharityLine([b], thisMonth)).map((b) => {
    const start = b.plan.startDate.slice(0, 7);
    const fromMonth = start > thisMonth ? start : thisMonth;
    const clearMonths = b.lines.filter((l) => isCharity(l.planningCategory) && l.period !== null && l.period >= fromMonth).map((l) => l.period as string).sort();
    const own = ownByMonth(b, fromMonth);
    const stop: CharityYearStop = { planId: b.plan.id, fromMonth, wholeYear: start >= thisMonth, clearMonths };
    return { budget: b, stop, own };
  });
  const firstOwn = candidates.flatMap((c) => c.own).find((m) => m.cents > 0);
  if (!firstOwn) return null;
  const chosen = candidates.filter((c) => c.stop.clearMonths.length > 0 || c.own.some((m) => m.cents > 0));
  const years = chosen.map((c) => c.stop);
  // Only the years that change are written; the others read as they are.
  const written = all.map((b) => {
    const y = years.find((s) => s.planId === b.plan.id);
    return y ? stoppedYear(b, y) : b;
  });
  // The token covers what the write reads or replaces, not only what shows: the usual amount, the
  // one-month amounts it clears, and the line's own saved changes, including any a one-month amount hides.
  const token = fingerprint(JSON.stringify(candidates.map((c) => [c.stop, c.own.map((m) => m.cents),
    c.budget.lines.filter((l) => isCharity(l.planningCategory) && (l.period === null || l.period >= c.stop.fromMonth)).map((l) => [l.period ?? "", l.amountCents]).sort(),
    c.budget.changes.filter((ch) => isCharity(ch.planningCategory) && ch.reason === "changed").map((ch) => [ch.fromMonth, ch.amountCents]).sort()])));
  return {
    cents: firstOwn.cents,
    centsFrom: firstOwn.month,
    fromMonth: years.map((y) => y.fromMonth).sort()[0],
    years,
    after: charityStillPlanned(written, thisMonth),
    token,
  };
}
