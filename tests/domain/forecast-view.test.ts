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

test("with an empty budget the pot's money is named from the Forecast's own months, and drives any runway it reports", async () => {
  const { forecastView, emptyBudgetWords } = await import("../../src/domain/forecast-view");
  const { DEFAULT_SALARY_ASSUMPTIONS } = await import("../../src/domain/salary");
  const plan = { id: "p", name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", createdAt: "" };
  const lines = [{ planId: "p", planningCategory: "Groceries", period: null, amountCents: 0 }];
  const pot = (fixedFrom: string) => ({ on: true, name: "Giving", kind: "monthly" as const, rateBps: null, fixedCents: 31_000, fixedFrom, counts: { me: true, partner: false, joint: true }, floorCents: 0 });
  const view = (fixedFrom: string | null, startingLiquidCents = 500_000) => forecastView({
    plan, plans: [plan], reads: new Map([["p", { lines, bigMonths: [] }]]), asOfDate: "2026-10-15", startingLiquidCents,
    assumptions: { ...DEFAULT_SALARY_ASSUMPTIONS, currentSalary: null, additionalSalary: null, pot: fixedFrom === null ? null : pot(fixedFrom) },
  });
  // No pot: nothing goes out, and the words say so.
  expect(view(null)).toMatchObject({ budgetEmpty: true, emptyBudgetPot: null });
  expect(emptyBudgetWords(null, "2026-11", null)).toBe("Your budget is empty, so nothing is planned to go out and there is no runway to work out yet.");
  // A set amount from January 2027: named with the first month the Forecast's own months take it.
  const later = view("2027-01");
  const firstCost = later.months.find((m) => m.costCents > 0)!;
  expect(later.emptyBudgetPot).toEqual({ name: "Giving", cents: firstCost.costCents, fromPeriod: firstCost.period });
  expect(later.emptyBudgetPot).toEqual({ name: "Giving", cents: 31_000, fromPeriod: "2027-01" });
  // $5,000 less $310 a month from January 2027 crosses zero in the 17th such month: May 2028.
  expect(later.runway.crossZeroPeriod).toBe("2028-05");
  expect(emptyBudgetWords(later.emptyBudgetPot, later.months[0].period, later.runway.crossZeroPeriod))
    .toBe("Your budget is empty, so the only money planned to go out is the $310.00 a month Giving puts aside starting January 2027. Counting only that, Drawable crosses zero in May 2028.");
  const rich = view("2026-11", 9_000_000);
  expect(emptyBudgetWords(rich.emptyBudgetPot, rich.months[0].period, rich.runway.crossZeroPeriod))
    .toBe("Your budget is empty, so the only money planned to go out is the $310.00 a month Giving puts aside. There is no runway to work out until the rest of your spending is budgeted.");
  // A pot that starts after the Forecast's last month (October 2028) is not named.
  expect(view("2028-11").emptyBudgetPot).toBeNull();
  // A budget with costs has no empty-budget pot.
  const full = forecastView({ plan, plans: [plan], reads: new Map([["p", { lines: [{ ...lines[0], amountCents: 41_000 }], bigMonths: [] }]]), asOfDate: "2026-10-15", startingLiquidCents: 500_000, assumptions: { ...DEFAULT_SALARY_ASSUMPTIONS, currentSalary: null, additionalSalary: null, pot: pot("2026-11") } });
  expect(full).toMatchObject({ budgetEmpty: false, emptyBudgetPot: null });
});

test("with an empty budget and a what-if on, a share-of-pay pot is counted on the what-if's salary, as the Forecast counts it", async () => {
  const { forecastView } = await import("../../src/domain/forecast-view");
  const { DEFAULT_SALARY_ASSUMPTIONS } = await import("../../src/domain/salary");
  const plan = { id: "p", name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", createdAt: "" };
  const lines = [{ planId: "p", planningCategory: "Groceries", period: null, amountCents: 0 }];
  const scenario = { id: "w", planId: "p", name: "New job", isDefault: false, income: { kind: "flat" }, expenseDeltas: [], createdAt: "" } as never;
  const whatIf = { scenarioId: "w", salaryGrossAnnualCents: 9_100_000, salaryFromPeriod: "2027-02", changes: [], rows: [] };
  // No saved salary: only the what-if's pay feeds the pot's share.
  const view = forecastView({
    plan, plans: [plan], reads: new Map([["p", { lines, bigMonths: [] }]]), asOfDate: "2026-10-15", startingLiquidCents: 500_000,
    scenario, whatIf,
    assumptions: { ...DEFAULT_SALARY_ASSUMPTIONS, currentSalary: null, additionalSalary: null, pot: { on: true, name: "Giving", kind: "percent", rateBps: 1000, fixedCents: null, fixedFrom: null, counts: { me: true, partner: false, joint: true }, floorCents: 0 } },
  });
  expect(view.budgetEmpty).toBe(true);
  const firstCost = view.months.find((m) => m.costCents > 0)!;
  expect(firstCost.period).toBe("2027-02");
  expect(view.emptyBudgetPot).toEqual({ name: "Giving", cents: firstCost.costCents, fromPeriod: "2027-02" });
});
