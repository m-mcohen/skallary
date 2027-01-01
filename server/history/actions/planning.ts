// What-ifs, goals and the Wish List.
import type { HistoryEntry, HistoryVerb } from "../../../src/domain/history.js";
import type { Goal } from "../../../src/domain/plan-types.js";
import {
  budgetLook, goalLinksLook, goalLook, scenarioLook, whatIfLook, wishLook, wishOrderLook, type BudgetLook,
} from "../looks.js";
import { budgetChanges } from "./budget.js";
import { entry, line, must, text, type ActionTable } from "./common.js";

// --- What-ifs --------------------------------------------------------------------------------------

const whatIfEntry = (verb: HistoryVerb, word: string, id: string, name: string) =>
  entry("what-if", verb, id, name, `${word} the what-if "${name}"`);

// --- Goals -----------------------------------------------------------------------------------------

const goalEntry = (verb: HistoryVerb, goal: Goal, said: string) => entry("goal", verb, goal.id, goal.name, said);

// --- The Wish List ---------------------------------------------------------------------------------

const wishLine = (word: "Added" | "Changed" | "Deleted", wish: { id: string; name: string }) =>
  line("wish", `wish:${wish.id}`, wish.name, `${word} the wish "${wish.name}"`);

export const planningRows: ActionTable = {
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

  "POST /wishlist": {
    look: (c) => wishLook(c.body?.id),
    stays: true,
    entries: (_c, before, after) => [wishLine(before ? "Changed" : "Added", after)],
  },
  "DELETE /wishlist/:id": {
    look: (c) => wishLook(c.params.id),
    entries: (_c, before, after) => (before && !after ? [wishLine("Deleted", before)] : []),
  },
  "PUT /wishlist/order": {
    look: () => wishOrderLook(),
    entries: () => [line("wish", "wish-order", null, "Changed the order of the Wish List")],
  },
};
