// The changes the history knows, one row per route, and the sentence each one leaves. A route that is not
// here counts as a change that was missed (server/history/recorder.ts).
import { formatCents, formatWholeDollars } from "../../src/domain/money.js";
import { formatPeriodLabel, localDateIso } from "../../src/domain/period.js";
import { MAASER_CATEGORY } from "../../src/domain/scenario.js";
import type { HistoryEntry, HistoryKind, HistoryVerb } from "../../src/domain/history.js";
import type { BigMonth, Goal } from "../../src/domain/plan-types.js";
import {
  bigMonthLook, budgetLook, filingLook, goalLinksLook, goalLook, monthNoteLook, planName, scenarioLook, whatIfLook,
  type BudgetLook, type LineAmounts,
} from "./looks.js";

export interface ActionContext { params: Record<string, string>; query: Record<string, unknown>; body: any; answer: any }
export interface Action {
  look?: (c: ActionContext) => unknown; // run before and after; equal means nothing changed: no line
  stays?: boolean; // the record the look reads exists after every success: null then means it was not found
  entries: (c: ActionContext, before: any, after: any) => HistoryEntry[];
}
export const NOT_RECORDED = "not recorded";

const money = (cents: number) => (cents % 100 === 0 ? formatWholeDollars(cents) : formatCents(cents));
const moneyOrNull = (cents: number | null) => (cents === null ? null : money(cents));
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A record that must be there after a success. Throwing gets the change noted as missed, not dropped. */
function must<T>(record: T | null | undefined): T {
  if (record === null || record === undefined) throw new Error("A changed record was not found.");
  return record;
}

function entry(
  kind: HistoryKind, verb: HistoryVerb, thingId: string, thingName: string | null, said: string,
  oldValue: string | null = null, newValue: string | null = null,
): HistoryEntry {
  return { kind, verb, thingId, thingName, said, oldValue, newValue };
}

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

const budgetChanges = (before: BudgetLook, after: BudgetLook) => moves(before, after).map((m) =>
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

// --- Filing ----------------------------------------------------------------------------------------

/** "Filed <merchant>" from its log row. An unfiled row has no old category to name. */
function filed(id: number): HistoryEntry[] {
  const row = must(filingLook(id));
  const none = row.fromCategory === "Uncategorized" || row.fromCategory === row.toCategory;
  return [entry("transaction", "filed", row.sourceTransactionId, row.label, `Filed ${row.label}`,
    none ? null : row.fromCategory, row.toCategory)];
}

function unfiled(id: number): HistoryEntry[] {
  const row = must(filingLook(id));
  return [entry("transaction", "filed", row.sourceTransactionId, row.label, `Undid the filing of ${row.label}`,
    row.fromCategory === row.toCategory ? null : row.toCategory, row.fromCategory)];
}

// --- What-ifs --------------------------------------------------------------------------------------

const whatIfEntry = (verb: HistoryVerb, word: string, id: string, name: string) =>
  entry("what-if", verb, id, name, `${word} the what-if "${name}"`);

// --- Goals -----------------------------------------------------------------------------------------

const goalEntry = (verb: HistoryVerb, goal: Goal, said: string) => entry("goal", verb, goal.id, goal.name, said);

/** A key is "METHOD /path" as registeredRoutes() gives it (server/api/contract.ts). */
export const ACTIONS: Record<string, Action | typeof NOT_RECORDED> = {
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

  "POST /categorizations": { entries: (c) => filed(c.answer.id) },
  "POST /review/file": {
    entries: (c) => (c.answer.rows as { filingId: number | null }[]).flatMap((r) => (r.filingId === null ? [] : filed(r.filingId))),
  },
  "POST /categorizations/:id/undo": { entries: (c) => (c.answer.undone ? unfiled(Number(c.params.id)) : []) },

  "POST /plans/:planId/what-ifs": {
    entries: (c) => {
      const id: string = c.answer.scenarioId;
      return [whatIfEntry("added", "Added", id, must(scenarioLook(id)).name)];
    },
  },
  "PUT /scenarios/:id/what-if": {
    look: (c) => whatIfLook(c.params.id),
    stays: true,
    entries: (c, _before, after) => [whatIfEntry("changed", "Changed", c.params.id, after.name)],
  },
  "POST /scenarios": {
    // The id as the route stores it: untrimmed.
    look: (c) => scenarioLook(c.body?.id),
    stays: true,
    entries: (_c, before, after) => {
      if (!before) return [whatIfEntry("added", "Added", after.id, after.name)];
      if (before.name !== after.name) {
        return [entry("what-if", "did", after.id, after.name, "Renamed a what-if", before.name, after.name)];
      }
      return [whatIfEntry("changed", "Changed", after.id, after.name)];
    },
  },
  "DELETE /scenarios/:id": {
    look: (c) => scenarioLook(c.params.id),
    entries: (_c, before, after) => (before && !after ? [whatIfEntry("deleted", "Deleted", before.id, before.name)] : []),
  },

  "POST /goals": {
    look: (c) => goalLook(text(c.body?.id)),
    stays: true,
    entries: (_c, before: Goal | null, after: Goal) => {
      if (!before) return [goalEntry("added", after, `Added the goal "${after.name}"`)];
      if (!!before.archivedAt !== !!after.archivedAt) {
        return [goalEntry("did", after, `${after.archivedAt ? "Archived" : "Unarchived"} the goal "${after.name}"`)];
      }
      return [goalEntry("changed", after, `Changed the goal "${after.name}"`)];
    },
  },
  "POST /goals/:id/state": {
    look: (c) => ({ goal: goalLook(c.params.id), budget: budgetLook() }),
    entries: (_c, before: { goal: Goal | null; budget: BudgetLook }, after: { goal: Goal | null; budget: BudgetLook }) => {
      const out: HistoryEntry[] = [];
      const was = must(before.goal);
      const is = must(after.goal);
      if (!!was.completedAt !== !!is.completedAt) {
        out.push(goalEntry("did", is, `Marked the goal "${is.name}" ${is.completedAt ? "complete" : "not complete"}`));
      }
      if (!was.ongoingStartedPeriod && is.ongoingStartedPeriod) {
        out.push(goalEntry("did", is, `Started the cost of the goal "${is.name}"`));
      }
      return [...out, ...budgetChanges(before.budget, after.budget)];
    },
  },
  "PUT /goals/:id/links": {
    look: (c) => (goalLook(c.params.id) ? goalLinksLook(c.params.id) : null),
    stays: true,
    entries: (c) => {
      const goal = must(goalLook(c.params.id));
      return [goalEntry("changed", goal, `Changed the accounts for the goal "${goal.name}"`)];
    },
  },
  "DELETE /goals/:id": {
    look: (c) => goalLook(c.params.id),
    entries: (_c, before: Goal | null, after: Goal | null) =>
      before && !after ? [goalEntry("deleted", before, `Deleted the goal "${before.name}"`)] : [],
  },
};

const decoded = (value: string) => {
  try { return decodeURIComponent(value); } catch { return value; }
};

/** The row for a request, matched as Express matches routes: any capitals, one trailing slash. */
export function findAction(method: string, path: string): { key: string; action: Action | typeof NOT_RECORDED; params: Record<string, string> } | null {
  const actual = path.replace(/\/$/, "").split("/");
  for (const [key, action] of Object.entries(ACTIONS)) {
    const [verb, pattern] = key.split(" ");
    const segments = pattern.split("/");
    if (verb !== method || segments.length !== actual.length) continue;
    const params: Record<string, string> = {};
    const matches = segments.every((segment, i) => {
      if (!segment.startsWith(":")) return segment.toLowerCase() === actual[i].toLowerCase();
      if (!actual[i]) return false;
      params[segment.slice(1)] = decoded(actual[i]);
      return true;
    });
    if (matches) return { key, action, params };
  }
  return null;
}
