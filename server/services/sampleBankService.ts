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
import { isSampleInstance, isWalkthroughInstance } from "../instance.js";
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
  return loadSampleBank(sqliteFinanceRepository(), demo);
}
