// Yearly bills, occasional extras, expected charges, holiday calendars, recurring marks and line planning.
import type { HistoryEntry } from "../../../src/domain/history.js";
import type { BillEventKind } from "../../../src/data/yearly-costs.store.js";
import { billLook, calendarLook, categoryPlanLook, chargeLook, choicesLook, raiseLook } from "../looks.js";
import { differences, line, moneyOrNull, must, type Action, type ActionTable } from "./common.js";

// --- Bills, extras and charges ---------------------------------------------------------------------

/** A saved record with a name and an amount. A bill's amount is one payment; null is an unknown one. */
interface Priced { id: number; label: string; amountCents: number | null }

/** The lines for one sort of record. `table` keeps its ids apart from the others'. */
function priced(table: string, noun: string) {
  const make = (word: string, r: Priced, oldCents: number | null, newCents: number | null): HistoryEntry =>
    line("recurring", `${table}:${r.id}`, r.label, `${word} the ${noun} "${r.label}"`, moneyOrNull(oldCents), moneyOrNull(newCents));
  return {
    added: (r: Priced) => make("Added", r, null, r.amountCents),
    // Values only when the amount typed is another one. A save of anything else has none, even when it moves
    // the saved amount, as a bill's can: it takes up what a payment taught (yearlyCostsService.updateBill).
    changed: (before: Priced, after: Priced, typedCents: number | null = after.amountCents) => (before.amountCents === typedCents
      ? make("Changed", after, null, null)
      : make("Changed", after, before.amountCents, after.amountCents)),
    deleted: (r: Priced) => make("Deleted", r, r.amountCents, null),
  };
}

const bills = priced("bill", "yearly bill");
const raises = priced("raise", "occasional extra");
const charges = priced("charge", "expected charge");

const EVENT_SAID: Record<BillEventKind, (bill: string) => string> = {
  picked: (bill) => `Picked the payment for ${bill}`,
  ticked: (bill) => `Marked ${bill} as paid`,
  "still-exists": (bill) => `Kept ${bill}`,
  gone: (bill) => `Marked ${bill} as gone`,
  "told-new-amount": (bill) => `Accepted the new amount of ${bill}`,
};

// --- Calendars, marks and planning -----------------------------------------------------------------

const calendarLine = (word: string, calendar: { id: string; name: string }) =>
  line("recurring", `calendar:${calendar.id}`, calendar.name, `${word} the holiday calendar "${calendar.name}"`);

const choiceAction: Action = {
  look: () => choicesLook(),
  entries: (_c, before: ReturnType<typeof choicesLook>, after: ReturnType<typeof choicesLook>) =>
    differences(before, after).map(({ key, was, is }) => (is
      ? line("recurring", `choice:${key}`, is.label, `Marked ${is.label} as ${is.choice === "recurring" ? "recurring" : "not recurring"}`)
      : line("recurring", `choice:${key}`, was!.label, `Cleared the recurring mark on ${was!.label}`))),
};

const planAction: Action = {
  look: () => categoryPlanLook(),
  entries: (_c, before: ReturnType<typeof categoryPlanLook>, after: ReturnType<typeof categoryPlanLook>) =>
    differences(before, after).map(({ key }) => line("recurring", `plan:${key}`, key, `Changed how ${key} is planned`)),
};

export const recurringRows: ActionTable = {
  "POST /yearly/bills": { entries: (c) => [bills.added(c.answer)] },
  "PUT /yearly/bills/:id": {
    look: (c) => billLook(c.params.id),
    stays: true,
    entries: (c, before, after) => [bills.changed(before, after, c.body.amountCents)],
  },
  "DELETE /yearly/bills/:id": {
    look: (c) => billLook(c.params.id),
    entries: (_c, before) => [bills.deleted(before)],
  },
  "POST /yearly/bills/:id/events": {
    entries: (c) => {
      const bill = must(billLook(c.params.id));
      return [line("recurring", `bill:${bill.id}`, bill.label, EVENT_SAID[c.body.kind as BillEventKind](bill.label))];
    },
  },

  "POST /yearly/raises": { entries: (c) => [raises.added(c.answer)] },
  // A change saves a new extra in place of the old one, so the look always moves: compare what was typed.
  "PUT /yearly/raises/:id": {
    look: (c) => raiseLook(c.params.id),
    entries: (c, before) => {
      const typed = (r: any) => JSON.stringify([r.label, r.amountCents, r.planningCategory, r.when]);
      return typed(must(before)) === typed(c.answer) ? [] : [raises.changed(before, c.answer)];
    },
  },
  "DELETE /yearly/raises/:id": {
    look: (c) => raiseLook(c.params.id),
    entries: (_c, before) => [raises.deleted(before)],
  },

  "POST /expected-charges": { entries: (c) => [charges.added(c.answer)] },
  "PUT /expected-charges/:id": {
    look: (c) => chargeLook(c.params.id),
    stays: true,
    entries: (_c, before, after) => [charges.changed(before, after)],
  },
  "DELETE /expected-charges/:id": {
    look: (c) => chargeLook(c.params.id),
    entries: (_c, before) => [charges.deleted(before)],
  },

  // No look: the file is read after the recorder runs. A named calendar is replaced.
  "POST /holiday-calendars/import": {
    entries: (c) => [calendarLine(c.query.calendarId === undefined ? "Added" : "Replaced", c.answer.calendar)],
  },
  "PUT /holiday-calendars/:id": {
    look: (c) => calendarLook(c.params.id),
    stays: true,
    entries: (_c, _before, after) => [calendarLine(after.on ? "Turned on" : "Turned off", after)],
  },
  "DELETE /holiday-calendars/:id": {
    look: (c) => calendarLook(c.params.id),
    entries: (_c, before, after) => (before && !after ? [calendarLine("Deleted", before)] : []),
  },

  "PUT /recurring-choices": choiceAction,
  "DELETE /recurring-choices": choiceAction,
  "POST /category-settings": planAction,
  "POST /category-settings/:category/pinned": planAction,
  "POST /category-settings/:category/recurring": planAction,
};
