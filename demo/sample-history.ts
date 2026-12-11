// demo/sample-history.ts
//
// The sample's earlier budget years. The generated history covers up to three calendar years,
// so the sample also gets a budget for each earlier year it touches, with every-month lines at
// that year's prices (PRICE_STEP a year back from the current budget's year). It creates only
// the years that have no budget yet and never changes the current one. Sample data only: the
// callers check the sample stamp first (the filled build, and the walk-through's finish).
import type { FinanceRepository } from "../server/repositories/financeRepository.js";
import { addMonths } from "../src/domain/scenario.js";
import type { DemoHousehold } from "./household.js";
import { priceBack } from "./sample-budget.js";

/** Lines that are choices, not prices: they stay the same every year. */
const NOT_A_PRICE = new Set(["Charity"]);

/**
 * Writes a budget for each calendar year the history covers other than the current plan's year,
 * unless some budget already covers that year. Safe to run again.
 */
/** What the history needs of the household: where it starts and how long it runs, the current budget year and its lines. */
export type SampleHistoryInput = Pick<DemoHousehold, "firstMonth" | "months" | "plan" | "budgetLines">;

export function writeSampleHistory(repo: FinanceRepository, demo: SampleHistoryInput, currentPlanId: string): void {
  const current = repo.getPlan(currentPlanId);
  if (!current) return;
  const currentYear = Number(current.startDate.slice(0, 4));
  const demoYear = Number(demo.plan.startDate.slice(0, 4));
  const lastMonth = addMonths(demo.firstMonth, demo.months - 1);
  for (let year = Number(demo.firstMonth.slice(0, 4)); year <= Number(lastMonth.slice(0, 4)); year++) {
    if (year === currentYear || repo.listPlans().some((p) => p.startDate.startsWith(String(year)))) continue;
    const back = demoYear - year;
    repo.startPlanWithLines(
      { id: `demo-${year}`, name: `${year} budget`, startDate: `${year}-01-01`, endDate: `${year}-12-31` },
      demo.budgetLines.map((l) => ({
        line: l.planningCategory,
        amountCents: NOT_A_PRICE.has(l.planningCategory) ? l.amountCents : priceBack(l.amountCents, back),
        source: "you" as const,
      })),
      `${year}-01-01T12:00:00.000Z`,
    );
  }
}
