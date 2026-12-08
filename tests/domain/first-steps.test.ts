// tests/domain/first-steps.test.ts -- the first steps checklist: what each step reads, and when the card shows.
import { expect, test } from "vitest";
import {
  applyFirstStepsChange, firstSteps, firstStepsFromSetting, firstStepsView, needsAccountsStep, type FirstStepsFacts,
} from "../../src/domain/first-steps";

const facts = (over: Partial<FirstStepsFacts> = {}): FirstStepsFacts =>
  ({ bankConnected: false, accountCount: 0, transactionCount: 0, waitingCount: 0, budgetLineCount: 0, goalCount: 0, wishCount: 0, layoutOpened: false, hiddenPages: [], ...over });

test("a new household with nothing yet has five steps, none done", () => {
  const s = firstSteps(facts(), true);
  expect(s.map((x) => x.id)).toEqual(["accounts", "file", "budget", "goal", "layout"]);
  expect(s.every((x) => !x.done)).toBe(true);
});
test("no transactions yet does not tick the filing step", () => {
  expect(firstSteps(facts({ waitingCount: 0, transactionCount: 0 }), true).find((x) => x.id === "file")!.done).toBe(false);
  expect(firstSteps(facts({ waitingCount: 0, transactionCount: 40 }), true).find((x) => x.id === "file")!.done).toBe(true);
  expect(firstSteps(facts({ waitingCount: 3, transactionCount: 40 }), true).find((x) => x.id === "file")!.done).toBe(false);
});
test("the bank step is needed only when there is really no bank and no account", () => {
  expect(needsAccountsStep(facts())).toBe(true);
  expect(needsAccountsStep(facts({ bankConnected: true }))).toBe(false);
  expect(needsAccountsStep(facts({ accountCount: 2 }))).toBe(false);
  expect(firstSteps(facts({ accountCount: 2 }), false).map((x) => x.id)).toEqual(["file", "budget", "goal", "layout"]);
});
test("once on the list, the bank step stays and ticks when an account arrives", () => {
  const on = { enabled: true, dismissed: false, layoutOpened: false, accountsStep: true };
  expect(firstStepsView(on, facts({ accountCount: 1 }), true).steps[0]).toMatchObject({ id: "accounts", done: true });
  expect(firstStepsView(on, facts({ bankConnected: true }), true).steps[0]).toMatchObject({ id: "accounts", done: true });
});
test("a step whose page is hidden is left out", () => {
  expect(firstSteps(facts({ hiddenPages: ["goals", "budget"] }), true).map((x) => x.id)).toEqual(["accounts", "file", "layout"]);
  expect(firstSteps(facts({ hiddenPages: ["transactions"] }), true).map((x) => x.id)).toEqual(["accounts", "budget", "goal", "layout"]);
});
test("the card shows only when switched on, not dismissed, setup finished, and something is left", () => {
  const on = { enabled: true, dismissed: false, layoutOpened: false, accountsStep: null };
  expect(firstStepsView(on, facts(), true).show).toBe(true);
  expect(firstStepsView(on, facts(), false).show).toBe(false);
  expect(firstStepsView({ ...on, dismissed: true }, facts(), true).show).toBe(false);
  expect(firstStepsView(firstStepsFromSetting(null), facts(), true).show).toBe(false);
  const allDone = facts({ accountCount: 1, transactionCount: 3, budgetLineCount: 2, wishCount: 1, layoutOpened: true });
  expect(firstStepsView({ ...on, accountsStep: true }, allDone, true)).toMatchObject({ show: false, doneCount: 5 });
});
test("a stored value that is junk reads as nothing saved", () => {
  const none = { enabled: false, dismissed: false, layoutOpened: false, accountsStep: null };
  expect(firstStepsFromSetting(null)).toEqual(none);
  expect(firstStepsFromSetting("not json")).toEqual(none);
  expect(firstStepsFromSetting('["x"]')).toEqual(none);
  expect(firstStepsFromSetting('{"enabled":"yes","accountsStep":3}')).toEqual(none);
  expect(firstStepsFromSetting('{"enabled":true,"dismissed":true,"layoutOpened":true,"accountsStep":false}')).toEqual({ enabled: true, dismissed: true, layoutOpened: true, accountsStep: false });
});
test("the view counts done steps and reports the dismissal", () => {
  const stored = { enabled: true, dismissed: false, layoutOpened: true, accountsStep: false };
  const view = firstStepsView(stored, facts({ layoutOpened: true }), true);
  expect(view.steps.find((s) => s.id === "layout")!.done).toBe(true);
  expect(view.doneCount).toBe(1);
  expect(view.dismissed).toBe(false);
});
test("switching on clears a dismissal; anything but a yes or no is refused", () => {
  const dismissed = { enabled: true, dismissed: true, layoutOpened: false, accountsStep: null };
  expect(applyFirstStepsChange(dismissed, { enabled: true })).toMatchObject({ enabled: true, dismissed: false });
  expect(applyFirstStepsChange(dismissed, { dismissed: false })).toMatchObject({ dismissed: false });
  expect(applyFirstStepsChange({ ...dismissed, dismissed: false }, { enabled: false })).toMatchObject({ enabled: false });
  for (const bad of [{ enabled: "yes" }, { dismissed: 1 }, null, [], "x", { other: true }, {}]) {
    expect(applyFirstStepsChange(dismissed, bad)).toBe("First steps are either shown or hidden.");
  }
});

test("Set up your budget opens the Set up budget dialog until the budget is set up, then just Budget", () => {
  const link = (budgetLineCount: number) => firstSteps(facts({ budgetLineCount }), true).find((s) => s.id === "budget")!.href;
  expect(link(0)).toBe("#/budget/month?setup=1");
  expect(link(3)).toBe("#/budget/month");
});
