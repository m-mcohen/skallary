// server/services/sampleHistoryService.ts
//
// The end of the sample walk-through's setup: the earlier years' budgets for the history the
// sample bank loaded (demo/sample-history.ts). It does nothing unless the open database is a
// walk-through sample, so the real app and the filled sample are never touched, and it never
// replaces or changes a budget that exists. It reads the history's bounds from the loaded
// transactions, so it matches what the bank step wrote whatever day the bank was loaded. It also
// writes the filled sample's yearly bills, their payments and the holiday raise (demo/write-yearly.ts),
// once: the bills need the earlier budgets' lines to exist, so they come after them.
import { SAMPLE_BUDGET } from "../../demo/sample-budget.js";
import { writeSampleHistory } from "../../demo/sample-history.js";
import { ACCOUNT_IDS } from "../../demo/household.js";
import { writeYearlyWith } from "../../demo/write-yearly.js";
import { addMonths } from "../../src/domain/scenario.js";
import { localDateIso } from "../../src/domain/period.js";
import { yearlyCostsService } from "./yearlyCostsService.js";
import { isSampleInstance, isWalkthroughInstance } from "../instance.js";
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";

export function writeWalkthroughHistory(currentPlanId: string, now: () => Date = () => new Date()): void {
  if (!isSampleInstance() || !isWalkthroughInstance()) return;
  const repo = sqliteFinanceRepository();
  const months = repo.getTransactions().map((t) => t.date.slice(0, 7)).sort();
  // Without the sample bank's history there is nothing for earlier budgets to sit under.
  if (months.length === 0) return;
  const firstMonth = months[0];
  const lastMonth = months[months.length - 1];
  const year = lastMonth.slice(0, 4);
  const planId = `demo-${year}`;
  let count = 1;
  while (addMonths(firstMonth, count - 1) < lastMonth) count++;
  writeSampleHistory(repo, {
    firstMonth, months: count,
    plan: { id: planId, name: `${year} budget`, startDate: `${year}-01-01`, endDate: `${year}-12-31` },
    budgetLines: SAMPLE_BUDGET.map(([planningCategory, amountCents]) => ({ planId, planningCategory, period: null, amountCents, source: "you" as const })),
  }, currentPlanId);
  // The yearly bills, once. The current budget has no lines yet, so no share is taken out of one: Set up
  // budget, next, leaves each bill's payments out of its line's suggestion, so each bill is budgeted once.
  const yearly = yearlyCostsService(now);
  if (yearly.listBills().length > 0 || yearly.listRaises().length > 0) return;
  repo.inTransaction(() => writeYearlyWith(repo, yearly, ACCOUNT_IDS.checking, localDateIso(now()), { firstMonth, endMonth: lastMonth }, false));
}
