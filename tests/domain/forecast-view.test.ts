// tests/domain/forecast-view.test.ts -- when the Forecast says the budget is empty. Values invented.
import { expect, test } from "vitest";

test("the budget counts as empty only when no cost has an amount in the forecast's months", async () => {
  const { budgetHasNoCosts } = await import("../../src/domain/forecast-view");
  const months = ["2027-01", "2027-02"];
  const line = (planningCategory: string, amountCents: number, period: string | null = null) => ({ planId: "p", planningCategory, period, amountCents });
  expect(budgetHasNoCosts([line("Groceries", 0), line("Paychecks", 500000)], [], months)).toBe(true);
  expect(budgetHasNoCosts([line("Groceries", 41000)], [], months)).toBe(false);
  expect(budgetHasNoCosts([line("Groceries", 41000, "2026-05")], [], months)).toBe(true);
  expect(budgetHasNoCosts([], [{ id: 1, planId: "p", planningCategory: "Travel", month: "2027-02", label: "Trip", amountCents: 90000, createdAt: "" }], months)).toBe(false);
});
