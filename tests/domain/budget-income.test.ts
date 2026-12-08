import { expect, test } from "vitest";
import { lineBudget, PAYCHECKS_LINE, salaryCovers, settingsMoneyIn, sideOf } from "../../src/domain/budget-income";
import { monthIncome, forecastEarners } from "../../src/domain/cash-forecast";
import type { SalaryAssumptions } from "../../src/domain/salary";
import { demoSalary } from "../demo";
import type { BigMonth, BudgetChange, BudgetLine } from "../../src/domain/plan-types";

const P = "plan-2026";
const salary: SalaryAssumptions = { ...demoSalary(), currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2026-11" } };
const line = (cat: string, amountCents: number, source: "you" | "suggested" = "suggested"): BudgetLine => ({ planId: P, planningCategory: cat, period: null, amountCents, source });
const big = (cat: string, month: string, amountCents: number): BigMonth => ({ id: 1, planId: P, planningCategory: cat, month, label: "Trip", amountCents, createdAt: "" });
const none = { changes: [] as BudgetChange[], bigMonths: [] as BigMonth[] };

test("sides: income and investment income read as income; saving lines are left out", () => {
  expect(sideOf("Paychecks")).toBe("income");
  expect(sideOf("Interest")).toBe("income");
  expect(sideOf("Groceries")).toBe("spending");
  expect(sideOf("Investing")).toBeNull();
});

test("Paychecks reads the money in from Settings, Salary; before the salary starts it has none", () => {
  expect(salaryCovers(salary, "2026-10")).toBe(false);
  expect(salaryCovers(salary, "2026-11")).toBe(true);
  expect(settingsMoneyIn(salary, "2026-10")).toEqual({ paycheckCents: null, maaserCents: 0 });
  const nov = monthIncome("2026-11", forecastEarners(salary, null, "2026-11"), salary);
  expect(settingsMoneyIn(salary, "2026-11")).toEqual({ paycheckCents: nov.bankCents, maaserCents: nov.maaserCents });
  const input = { ...none, lines: [line(PAYCHECKS_LINE, 99999)], salary };
  expect(lineBudget(input, PAYCHECKS_LINE, "income", "2026-10")).toEqual({ cents: null, from: "none", bigMonthCents: 0 });
  expect(lineBudget(input, PAYCHECKS_LINE, "income", "2026-11")).toEqual({ cents: nov.bankCents, from: "settings", bigMonthCents: 0 });
});

test("Charity reads the larger of its amount and the pot's amount from Settings", () => {
  const maaser = settingsMoneyIn(salary, "2026-11").maaserCents;
  expect(maaser).toBeGreaterThan(5000);
  const input = { ...none, lines: [line("Charity", 5000)], salary };
  expect(lineBudget(input, "Charity", "spending", "2026-10")).toEqual({ cents: 5000, from: "budget", bigMonthCents: 0 });
  expect(lineBudget(input, "Charity", "spending", "2026-11")).toEqual({ cents: maaser, from: "maaser", bigMonthCents: 0 });
});

test("a big month adds to its line in its month only", () => {
  const input = { changes: [], bigMonths: [big("Gifts", "2026-12", 40000)], lines: [line("Gifts", 10000)], salary };
  expect(lineBudget(input, "Gifts", "spending", "2026-11")).toEqual({ cents: 10000, from: "budget", bigMonthCents: 0 });
  expect(lineBudget(input, "Gifts", "spending", "2026-12")).toEqual({ cents: 50000, from: "budget", bigMonthCents: 40000 });
});

test("a line with no budget row has none; an income line cleared to zero has none", () => {
  const input = { ...none, lines: [line("Business Income", 0)], salary };
  expect(lineBudget(input, "Clothing", "spending", "2026-10")).toEqual({ cents: null, from: "none", bigMonthCents: 0 });
  expect(lineBudget(input, "Business Income", "income", "2026-10")).toEqual({ cents: null, from: "none", bigMonthCents: 0 });
  const set = { ...none, lines: [line("Business Income", 0, "you")], salary };
  expect(lineBudget(set, "Business Income", "income", "2026-10")).toEqual({ cents: 0, from: "budget", bigMonthCents: 0 });
});

// With no Charity row, Charity still reads the pot's amount from Settings.
test("Charity with no budget row still reads the pot's amount", () => {
  const maaser = settingsMoneyIn(salary, "2026-11").maaserCents;
  const input = { ...none, lines: [line("Groceries", 1000)], salary };
  expect(lineBudget(input, "Charity", "spending", "2026-11")).toEqual({ cents: maaser, from: "maaser", bigMonthCents: 0 });
  expect(lineBudget(input, "Charity", "spending", "2026-10")).toEqual({ cents: null, from: "none", bigMonthCents: 0 });
});

test("the pot's month for the hidden-pot message is what the Forecast counts, a set amount included with no salary", async () => {
  const { potStillTakes } = await import("../../src/domain/budget-income");
  const { cashForecast } = await import("../../src/domain/cash-forecast");
  const fixed = { on: true, name: "Giving", kind: "monthly" as const, rateBps: null, fixedCents: 13_700, fixedFrom: null, counts: { me: true, partner: false, joint: true }, floorCents: 0 };
  const noPay: SalaryAssumptions = { ...demoSalary(), currentSalary: null, additionalSalary: null, pot: fixed };
  const stopped: SalaryAssumptions = { ...noPay, pot: { ...fixed, on: false } };
  const forecastWith = (a: SalaryAssumptions) => cashForecast({ budgetLines: [], asOfDate: "2026-09-15", assumptions: a, horizonMonths: 1 })[0].costCents;
  const counted = forecastWith(noPay) - forecastWith(stopped);
  expect(counted).toBe(13_700);
  expect(potStillTakes(noPay, "2026-10")).toEqual({ cents: counted, fromMonth: "2026-10" });
  expect(potStillTakes(stopped, "2026-10")).toBeNull();
  // A set amount that starts later is named with its first month.
  expect(potStillTakes({ ...noPay, pot: { ...fixed, fixedFrom: "2027-02" } }, "2026-10")).toEqual({ cents: 13_700, fromMonth: "2027-02" });
  // A share of pay with no salary takes nothing.
  expect(potStillTakes({ ...noPay, pot: { ...fixed, kind: "percent", rateBps: 600, fixedCents: null } }, "2026-10")).toBeNull();
});

test("the hidden-pot message looks as far ahead as the Forecast does, and no further", async () => {
  const { potStillTakes } = await import("../../src/domain/budget-income");
  const { cashForecast } = await import("../../src/domain/cash-forecast");
  const fixed = { on: true, name: "Giving", kind: "monthly" as const, rateBps: null, fixedCents: 13_700, fixedFrom: null, counts: { me: true, partner: false, joint: true }, floorCents: 0 };
  const from = (fixedFrom: string): SalaryAssumptions => ({ ...demoSalary(), currentSalary: null, additionalSalary: null, pot: { ...fixed, fixedFrom } });
  // The Forecast seen in October 2026: November 2026 through October 2028.
  const months = cashForecast({ budgetLines: [], asOfDate: "2026-10-15", assumptions: from("2028-10"), noIncome: false });
  expect(months.at(-1)).toMatchObject({ period: "2028-10", costCents: 13_700 });
  // Fourteen months ahead, and the Forecast's last month, both count; a month past it does not.
  expect(potStillTakes(from("2027-12"), "2026-10")).toEqual({ cents: 13_700, fromMonth: "2027-12" });
  expect(potStillTakes(from("2028-10"), "2026-10")).toEqual({ cents: 13_700, fromMonth: "2028-10" });
  expect(cashForecast({ budgetLines: [], asOfDate: "2026-10-15", assumptions: from("2028-11") }).every((m) => m.costCents === 0)).toBe(true);
  expect(potStillTakes(from("2028-11"), "2026-10")).toBeNull();
});

test("what the Charity line still plans is read as the Forecast reads it, and stops from this month in each open budget year", async () => {
  const { charityLineStillPlans } = await import("../../src/domain/budget-income");
  const { cashForecast } = await import("../../src/domain/cash-forecast");
  const { linesAcrossPlans } = await import("../../src/domain/plans-across");
  const year = (y: string) => ({ id: `p${y}`, name: y, startDate: `${y}-01-01`, endDate: `${y}-12-31`, createdAt: "" });
  const charity = (planId: string, amountCents: number, period: string | null = null) => ({ planId, planningCategory: "Charity", period, amountCents });
  // One open year that plans $180 a month: stopped from this month, as the Forecast's next month counts it.
  const one = [{ plan: year("2026"), lines: [charity("p2026", 18_000)] }];
  const counted = cashForecast({ budgetLines: one[0].lines, asOfDate: "2026-10-15", assumptions: { ...demoSalary(), currentSalary: null, additionalSalary: null, pot: null }, horizonMonths: 1 })[0].costCents;
  expect(counted).toBe(18_000);
  expect(charityLineStillPlans(one, "2026-10")).toEqual({ cents: 18_000, fromMonth: "2026-10", stops: [{ planId: "p2026", fromMonth: "2026-10" }] });
  // Nothing planned: no offer.
  expect(charityLineStillPlans([{ plan: year("2026"), lines: [charity("p2026", 0)] }], "2026-10")).toBeNull();
  // This year plans nothing but next year does: named from next year, stopped in next year only.
  const two = [{ plan: year("2026"), lines: [charity("p2026", 0)] }, { plan: year("2027"), lines: [charity("p2027", 9_000)] }];
  const across = linesAcrossPlans(two.map((b) => b.plan), new Map(two.map((b) => [b.plan.id, b.lines])), ["2026-12", "2027-01"]);
  expect(across.filter((l) => l.planningCategory === "Charity").map((l) => l.amountCents)).toEqual([0, 9_000]);
  expect(charityLineStillPlans(two, "2026-10")).toEqual({ cents: 9_000, fromMonth: "2027-01", stops: [{ planId: "p2027", fromMonth: "2027-01" }] });
  // Both years plan it: each is stopped, this one from this month, next one from its start.
  const both = [{ plan: year("2026"), lines: [charity("p2026", 18_000)] }, { plan: year("2027"), lines: [charity("p2027", 9_000)] }];
  expect(charityLineStillPlans(both, "2026-10")!.stops).toEqual([{ planId: "p2026", fromMonth: "2026-10" }, { planId: "p2027", fromMonth: "2027-01" }]);
  // A finished year cannot be changed, so it is not offered.
  expect(charityLineStillPlans([{ plan: year("2025"), lines: [charity("p2025", 18_000)] }], "2026-10")).toBeNull();
  // A one-month amount past the Forecast's last month (October 2028) is not counted.
  expect(charityLineStillPlans([{ plan: year("2026"), lines: [charity("p2026", 7_000, "2028-11")] }], "2026-10")).toBeNull();
  expect(charityLineStillPlans([{ plan: year("2026"), lines: [charity("p2026", 7_000, "2028-10")] }], "2026-10")).toEqual({ cents: 7_000, fromMonth: "2028-10", stops: [{ planId: "p2026", fromMonth: "2026-10" }] });
});
