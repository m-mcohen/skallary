// Budget amounts, new budgets, big months and month notes.
import { formatPeriodLabel, localDateIso } from "../../../src/domain/period.js";
import { MAASER_CATEGORY } from "../../../src/domain/scenario.js";
import type { HistoryEntry, HistoryVerb } from "../../../src/domain/history.js";
import type { BigMonth } from "../../../src/domain/plan-types.js";
import { bigMonthLook, budgetLook, monthNoteLook, planName, type BudgetLook, type LineAmounts } from "../looks.js";
import { entry, money, moneyOrNull, must, text, type Action, type ActionTable } from "./common.js";

// --- Budget amounts --------------------------------------------------------------------------------

interface Move {
  planId: string;
  line: string;
  /** Blank: the every-month amount moved. Otherwise the first month that did. */
  month: string;
  /** What tells the lines apart: `month`, or the month an every-month line's values are from when not this one. */
  joinMonth: string;
  /** " for March 2027" or " from March 2027"; blank with the every-month amount. */
  when: string;
  /** The budget's name, in brackets, when more than one is saved. */
  which: string;
  oldValue: string | null;
  newValue: string | null;
}

const amountIn = (line: LineAmounts | undefined, month: string): number | null => (line ? line.months[month] ?? line.every : null);

/** What moved in each budget's own months, as the Budget screen shows them. */
function moves(before: BudgetLook, after: BudgetLook): Move[] {
  const out: Move[] = [];
  const thisMonth = localDateIso().slice(0, 7);
  for (const plan of after.plans) {
    const was = before.lines[plan.id] ?? {};
    const is = after.lines[plan.id] ?? {};
    const which = after.plans.length > 1 ? ` (${plan.name})` : "";
    for (const line of [...new Set([...Object.keys(was), ...Object.keys(is)])].sort()) {
      const b = was[line];
      const a = is[line];
      // A new line with $0 every month and money from a month on (a started goal's cost) is told by those months.
      const startsLater = !b && a?.every === 0 && plan.months.some((m) => amountIn(a, m) !== 0);
      const moved = plan.months.filter((m) => (startsLater ? amountIn(a, m) !== 0 : amountIn(b, m) !== amountIn(a, m)));
      if (moved.length === 0) continue;
      const every = !startsLater && (b?.every ?? null) !== (a?.every ?? null);
      const month = every ? "" : moved[0];
      const shown = every && moved.includes(thisMonth) ? thisMonth : moved[0];
      const when = every ? "" : ` ${moved.length === 1 ? "for" : "from"} ${formatPeriodLabel(month)}`;
      const joinMonth = every && shown === thisMonth ? "" : shown;
      out.push({ planId: plan.id, line, month, joinMonth, when, which, oldValue: moneyOrNull(amountIn(b, shown)), newValue: moneyOrNull(amountIn(a, shown)) });
    }
  }
  return out;
}

const budgetEntry = (m: Move, verb: HistoryVerb, said: string) =>
  entry("budget", verb, `${m.planId}:${m.line}:${m.joinMonth}`, m.line, said, m.oldValue, m.newValue);

export const budgetChanges = (before: BudgetLook, after: BudgetLook) => moves(before, after).map((m) =>
  budgetEntry(m, "changed", `Changed the ${m.line} budget${m.which}${m.when}`));

const budgetAction: Action = {
  look: () => budgetLook(),
  entries: (_c, before, after) => budgetChanges(before, after),
};

const resetAction: Action = {
  look: () => budgetLook(),
  entries: (_c, before, after) => moves(before, after).map((m) =>
    budgetEntry(m, "did", `Put the ${m.line} budget${m.which} back to the suggested amount${m.when}`)),
};

const charityStopAction: Action = {
  look: () => budgetLook(),
  entries: (_c, before, after) => moves(before, after).map((m) =>
    budgetEntry(m, "did", `Stopped planning a monthly amount for ${MAASER_CATEGORY}${m.which}${m.when}`)),
};

// --- New budgets, big months, month notes ----------------------------------------------------------

function newBudget(id: string): HistoryEntry {
  const name = must(planName(id));
  return entry("budget", "added", id, name, `Added the budget "${name}"`);
}

const bigMonthEntry = (verb: HistoryVerb, word: string, b: BigMonth, oldValue: string | null, newValue: string | null) =>
  entry("budget", verb, `big-month:${b.id}`, b.label, `${word} the big month "${b.label}"`, oldValue, newValue);

const bigMonthAction: Action = {
  look: (c) => bigMonthLook(c.params.id),
  entries: (_c, before: BigMonth | null, after: BigMonth | null) => {
    if (!after) return before ? [bigMonthEntry("deleted", "Deleted", before, money(before.amountCents), null)] : [];
    if (!before) return [];
    // The same amount twice would read as put back: a new name or month has no values.
    const same = before.amountCents === after.amountCents;
    return [bigMonthEntry("changed", "Changed", after, same ? null : money(before.amountCents), same ? null : money(after.amountCents))];
  },
};

export const budgetRows: ActionTable = {
  "POST /plans/:planId/lines/:line/change": budgetAction,
  "POST /plans/:planId/lines/:line/reset": resetAction,
  "POST /budget-lines": budgetAction,
  "DELETE /budget-lines": budgetAction,
  "POST /plans/:id/seed-budget": budgetAction,
  "POST /plans/:planId/apply-setup": budgetAction,
  "POST /charity-line/stop": charityStopAction,

  "POST /plans": { entries: (c) => [newBudget(c.answer.id)] },
  "POST /plans/next-year": { entries: (c) => [newBudget(c.answer.plan.id)] },
  "POST /setup/finish": { entries: (c) => (c.answer.created ? [newBudget(c.answer.planId)] : []) },

  "POST /plans/:planId/big-months": {
    entries: (c) => [bigMonthEntry("added", "Added", c.answer, null, money(c.answer.amountCents))],
  },
  "PUT /big-months/:id": bigMonthAction,
  "DELETE /big-months/:id": bigMonthAction,
  // Only that the note moved, never what it says.
  "PUT /plans/:planId/month-notes": {
    look: (c) => monthNoteLook(c.params.planId, text(c.body?.planningCategory), text(c.body?.month)),
    entries: (c) => {
      const line = text(c.body.planningCategory);
      const month = text(c.body.month);
      return [entry("budget", "changed", `note:${c.params.planId}:${line}:${month}`, line,
        `Changed the note on ${line} for ${formatPeriodLabel(month)}`)];
    },
  },
};
