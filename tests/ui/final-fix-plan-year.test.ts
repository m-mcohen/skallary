// tests/ui/final-fix-plan-year.test.ts
//
// The Recurring check's default readers pick the budget that holds the month or year asked about, not today's.
// The database calls are stood in for; the readers themselves are the app's own. Invented figures only.
import { describe, expect, test, vi } from "vitest";

const plans = vi.hoisted(() => [
  { id: "p26", name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", createdAt: "" },
  { id: "p27", name: "2027", startDate: "2027-01-01", endDate: "2027-12-31", createdAt: "" },
] as { id: string; name: string; startDate: string; endDate: string; createdAt: string }[]);
const lineSets = vi.hoisted((): Record<string, { planId: string; planningCategory: string; period: string | null; amountCents: number }[]> => ({
  p26: [{ planId: "p26", planningCategory: "Groceries", period: null, amountCents: 50000 }, { planId: "p26", planningCategory: "Water", period: "2026-03", amountCents: 9000 }],
  p27: [{ planId: "p27", planningCategory: "Rent", period: null, amountCents: 200000 }, { planId: "p27", planningCategory: "Water", period: "2027-03", amountCents: 9500 }],
}));
vi.mock("../../src/ui/lib/db", async (orig) => ({
  ...(await orig<object>()),
  listPlansUI: async () => plans,
  getBudgetLinesUI: async (_db: unknown, id: string) => lineSets[id],
}));
vi.mock("../../src/ui/lib/db-yearly", async (orig) => ({
  ...(await orig<object>()),
  listBillsUI: async () => [{ planningCategory: "Car", amountCents: 100000, archivedAt: null }],
  getBudgetExtrasFullUI: async () => ({ changes: [], bigMonths: [], notes: [], yearlyTxnIds: [] }),
}));

import { defaultRecurringDataLayer as d } from "../../src/ui/recurring/useRecurring";
const db = {} as never;

describe("the default readers follow the period asked about", () => {
  test("monthly: the plan holding the as-of month, whatever today is", async () => {
    expect(await d.getBudgetedLines(db, "2027-06")).toEqual(["Rent"]);
    expect(await d.getBudgetedLines(db, "2026-06")).toEqual(["Groceries"]);
  });
  test("yearly: the as-of year's plan lines (a March-only Water line counts) and yearly bills", async () => {
    expect((await d.getYearPlannedLines(db, "2027")).sort()).toEqual(["Car", "Rent", "Water"]);
    expect((await d.getYearPlannedLines(db, "2026")).sort()).toEqual(["Car", "Groceries", "Water"]);
  });
  test("a year with no budget of its own falls back like the monthly reader: the latest earlier budget's every-month lines, plus yearly bills", async () => {
    expect((await d.getYearPlannedLines(db, "2028")).sort()).toEqual(["Car", "Rent"]);
  });
  test("January 2027 with only a 2026 budget: the active yearly Car bill still counts", async () => {
    const saved = plans.splice(1, 1);
    try {
      expect((await d.getYearPlannedLines(db, "2027")).sort()).toEqual(["Car", "Groceries"]);
      expect(await d.getBudgetedLines(db, "2027-01")).toEqual(["Groceries"]);
    } finally { plans.push(...saved); }
  });
  test("overlapping budgets: each month's coverage comes from the one budget in effect, as the monthly reader picks it", async () => {
    // Two full-year 2027 budgets; the first listed holds every month. A line only the second has is not covered.
    plans.push({ id: "p27b", name: "2027 copy", startDate: "2027-01-01", endDate: "2027-12-31", createdAt: "" });
    lineSets.p27b = [{ planId: "p27b", planningCategory: "Insurance", period: null, amountCents: 1000 }];
    try {
      expect(await d.getBudgetedLines(db, "2027-06")).toEqual(["Rent"]);
      expect((await d.getYearPlannedLines(db, "2027")).sort()).toEqual(["Car", "Rent", "Water"]);
    } finally { plans.pop(); delete lineSets.p27b; }
  });
});
