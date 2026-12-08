// tests/domain/charity-line.test.ts -- what "Also stop planning $X a month for Charity" would change, and
// what still counts on Charity afterwards. Values invented.
import { expect, test } from "vitest";
import { charityLineStop, charityStillPlanned, hasOpenCharityLine, stoppedYear, type CharityBudget } from "../../src/domain/charity-line";
import type { BudgetChange, BudgetLine } from "../../src/domain/plan-types";

const year = (y: string) => ({ id: `p${y}`, name: y, startDate: `${y}-01-01`, endDate: `${y}-12-31`, createdAt: "" });
const line = (planId: string, planningCategory: string, amountCents: number, period: string | null = null): BudgetLine => ({ planId, planningCategory, period, amountCents });
const change = (planId: string, fromMonth: string, amountCents: number, reason: "changed" | "goal" = "changed"): BudgetChange =>
  ({ id: 1, planId, planningCategory: "Charity", fromMonth, amountCents, reason, goalId: reason === "goal" ? "g" : null, createdAt: "" });
const budget = (y: string, lines: BudgetLine[], changes: BudgetChange[] = []): CharityBudget => ({ plan: year(y), lines, changes, bigMonths: [] });

test("every open year is stopped, past any forecast horizon; this year from this month, later years whole", () => {
  const budgets = [
    budget("2025", [line("p2025", "Charity", 12_000)]),
    budget("2026", [line("p2026", "Charity", 18_000), line("p2026", "Charity", 40_000, "2026-03"), line("p2026", "Charity", 30_000, "2026-11"), line("p2026", "Groceries", 61_000)]),
    budget("2027", [line("p2027", "Charity", 9_000)], [change("p2027", "2027-06", 11_000)]),
    // Three years ahead: beyond the Forecast's 24 months, still open, still stopped.
    budget("2029", [line("p2029", "Charity", 7_000, "2029-08")]),
  ];
  const stop = charityLineStop(budgets, "2026-10")!;
  expect(stop).toMatchObject({ cents: 18_000, centsFrom: "2026-10", fromMonth: "2026-10" });
  expect(stop.years).toEqual([
    { planId: "p2026", fromMonth: "2026-10", wholeYear: false, clearMonths: ["2026-11"] },
    { planId: "p2027", fromMonth: "2027-01", wholeYear: true, clearMonths: [] },
    { planId: "p2029", fromMonth: "2029-01", wholeYear: true, clearMonths: ["2029-08"] },
  ]);
  expect(stop.after).toEqual({ goals: null, bigMonths: 0 });
  // Once written, nothing is left to stop; the finished year, earlier months and Groceries read as before.
  const after = budgets.map((b) => { const y = stop.years.find((s) => s.planId === b.plan.id); return y ? stoppedYear(b, y) : b; });
  expect(charityLineStop(after, "2026-10")).toBeNull();
  expect(after[0]).toEqual(budgets[0]);
  expect(after[1].lines).toContainEqual(line("p2026", "Charity", 40_000, "2026-03"));
  expect(after[1].lines).toContainEqual(line("p2026", "Charity", 18_000));
  expect(after[1].lines).toContainEqual(line("p2026", "Groceries", 61_000));
});

test("goal additions are kept and named; the amount on the button is only what the stop takes off", () => {
  const budgets = [budget("2026", [line("p2026", "Charity", 18_000)], [change("p2026", "2026-11", 5_000, "goal")])];
  const stop = charityLineStop(budgets, "2026-10")!;
  expect(stop.cents).toBe(18_000);
  expect(stop.after.goals).toEqual({ cents: 5_000, fromMonth: "2026-11" });
  const after = stoppedYear(budgets[0], stop.years[0]);
  expect(after.changes.filter((c) => c.reason === "goal")).toEqual(budgets[0].changes);
  expect(charityStillPlanned([after], "2026-10").goals).toEqual({ cents: 5_000, fromMonth: "2026-11" });
  // A one-month amount was hiding a goal addition in its month; cleared, the goal shows there too.
  const hidden = [budget("2026", [line("p2026", "Charity", 0), line("p2026", "Charity", 20_000, "2026-12")], [change("p2026", "2026-10", 3_000, "goal")])];
  expect(charityLineStop(hidden, "2026-10")).toMatchObject({ cents: 17_000, centsFrom: "2026-12", after: { goals: { cents: 3_000, fromMonth: "2026-10" } } });
  // Big months on Charity from this month on still count, and are said.
  const big = [{ ...budgets[0], bigMonths: [{ id: 1, planId: "p2026", planningCategory: "Charity", month: "2026-12", label: "Year-end gift", amountCents: 50_000, createdAt: "" }] }];
  expect(charityLineStop(big, "2026-10")!.after.bigMonths).toBe(1);
});

test("nothing to stop: no line in an open year, or a line that plans nothing of its own", () => {
  expect(hasOpenCharityLine([budget("2025", [line("p2025", "Charity", 12_000)]), budget("2026", [line("p2026", "Groceries", 1)])], "2026-10")).toBe(false);
  expect(charityLineStop([budget("2025", [line("p2025", "Charity", 12_000)])], "2026-10")).toBeNull();
  expect(charityLineStop([budget("2026", [line("p2026", "Charity", 0)], [change("p2026", "2026-10", 4_000, "goal")])], "2026-10")).toBeNull();
  // This year plans nothing, next year does: only next year is written.
  const two = [budget("2026", [line("p2026", "Charity", 0)]), budget("2027", [line("p2027", "Charity", 9_000)])];
  expect(charityLineStop(two, "2026-10")).toMatchObject({ cents: 9_000, centsFrom: "2027-01", fromMonth: "2027-01", years: [{ planId: "p2027" }] });
});
