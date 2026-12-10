import { sampleStartFile } from "../platform.js";
// server/services/sampleBankService.ts
//
// The walk-through sample's pretend bank: the bank step's "Use the sample bank" button loads
// the invented household's accounts, two years of transactions ending today and the month-end
// balances, through the same loader the filled sample build uses (demo/sample-bank.ts).
// Only a sample built for the walk-through may do this; a real install or the filled sample
// is refused, whatever the request says.
import { buildDemo } from "../../demo/household.js";
import { loadSampleBank } from "../../demo/sample-bank.js";
import { localDateIso } from "../../src/domain/period.js";
import { addMonths } from "../../src/domain/scenario.js";
import { isSampleInstance, isWalkthroughInstance } from "../instance.js";
import { ACCOUNT_IDS } from "../../demo/sample-budget.js";
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";

export { SampleBankAlreadyLoaded } from "../../demo/sample-bank.js";

/** What the route answers on a real install. */
export const SAMPLE_BANK_REFUSED = "Only the sample can load the sample bank.";
/** What the route answers on the filled sample, which already has its year of data. */
export const SAMPLE_BANK_FILLED = `The sample bank loads only at the start of a walk-through. Start one with ${sampleStartFile()}.`;

export class SampleBankRefused extends Error {
  constructor(message: string = SAMPLE_BANK_REFUSED) {
    super(message);
    this.name = "SampleBankRefused";
  }
}

/** Loads the sample bank on the walk-through sample; throws SampleBankRefused anywhere else. */
export function loadWalkthroughBank(today: string = localDateIso()): { accounts: number; transactions: number } {
  if (!isSampleInstance()) throw new SampleBankRefused();
  if (!isWalkthroughInstance()) throw new SampleBankRefused(SAMPLE_BANK_FILLED);
  const demo = buildDemo({ endMonth: today.slice(0, 7), through: today });
  const repo = sqliteFinanceRepository();
  // The bank and the goal go in together, so a failure leaves neither.
  return repo.inTransaction(() => {
    const loaded = loadSampleBank(repo, demo);
    addSampleGoal(repo, today);
    return loaded;
  });
}

/** The invented emergency fund: $15,000 to reach, with $6,000 of the sample's rainy day savings set aside for it. */
const SAMPLE_GOAL_ID = "demo-emergency-fund";
/** The goal also plans $500 a month, so its card shows a real plan rather than "No plan yet". The target is the first of the month 18 months after the sample is loaded, so it never falls in the past and the goal shows a plan. */
export function sampleGoalTargetDate(today: string): string {
  return `${addMonths(today.slice(0, 7), 18)}-01`;
}

function addSampleGoal(repo: ReturnType<typeof sqliteFinanceRepository>, today: string): void {
  repo.upsertGoal({
    id: SAMPLE_GOAL_ID,
    name: "Emergency fund",
    goalType: "emergency_fund",
    targetAmountCents: 15_000_00,
    targetDate: sampleGoalTargetDate(today),
    priority: 0,
    currentAmountCents: 0,
    plannedMonthlyCents: 500_00,
    notes: "",
    archivedAt: null,
  });
  repo.replaceGoalAccountLinks(SAMPLE_GOAL_ID, [{ goalId: SAMPLE_GOAL_ID, accountId: ACCOUNT_IDS.savings, mode: "fixed", amountCents: 6_000_00 }]);
}
