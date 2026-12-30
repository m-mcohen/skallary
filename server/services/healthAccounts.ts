// server/services/healthAccounts.ts -- the server's reader of the HSA, from the stored rows.
//
// Imports only the database handle, the one stored-data reader and the domain module, so any
// service can import it without a cycle.
import { openRepo } from "../db/openDb.js";
import { readHealthAccountIds, readHealthInput } from "../../src/data/health-input.node.js";
import { stampHealthAccounts, type HealthInput } from "../../src/domain/pots/health-pot.js";
import type { Account } from "../../src/domain/types.js";

/** What every server path hands the prepare functions. */
export function healthInputOnRead(): HealthInput {
  return readHealthInput(openRepo());
}

/**
 * The accounts with the HSA's stamps, so a screen can build the same input. The ids come from the
 * stored accounts read here, never from `accounts`, which may already have been changed for display.
 */
export function healthAccountsOnRead(accounts: Account[]): Account[] {
  const ids = readHealthAccountIds(openRepo());
  return stampHealthAccounts(accounts, ids, ids.medicalCategories, ids.charity);
}
