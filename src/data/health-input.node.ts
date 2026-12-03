// src/data/health-input.node.ts -- the only code that turns stored data into an HSA input.
//
// It reads the accounts as stored (their own charity and savings flags, never a list changed for
// display), the category mapping, the include-the-partner's-accounts setting, and the HSA's pot and
// account rows. The server, the file-based commands and the figure scripts all read the HSA here,
// so every path that works out figures reads it the same way.
import type { NodeRepository } from "./repo.node.js";
import { potsStore } from "./pots.store.js";
import { withEffectiveInclude } from "../domain/account-filter.js";
import { includePartnerFromSetting, INCLUDE_PARTNER_KEY } from "../domain/household.js";
import {
  HEALTH_POT_ID, cleanHealthPot, healthAccountIds, healthInputFrom, type HealthInput, type HealthPot,
} from "../domain/pots/health-pot.js";

/** The stored HSA, cleaned; null when none is stored or it does not clean. */
function storedPot(repo: NodeRepository): { pot: HealthPot | null; stored: { accountId: string; current: boolean }[] } {
  const store = potsStore(repo.connection());
  const row = store.getPot(HEALTH_POT_ID);
  if (!row) return { pot: null, stored: [] };
  const settings = (row.settings ?? {}) as { categories?: unknown };
  const cleaned = cleanHealthPot({ on: row.on, name: row.name, startMonth: row.startMonth, categories: settings.categories });
  return { pot: typeof cleaned === "string" ? null : cleaned, stored: store.potAccounts(HEALTH_POT_ID) };
}

export function readHealthInput(repo: NodeRepository): HealthInput {
  const { pot, stored } = storedPot(repo);
  const includePartner = includePartnerFromSetting(repo.getSetting(INCLUDE_PARTNER_KEY));
  return healthInputFrom(withEffectiveInclude(repo.getAccounts(), includePartner), pot, stored, repo.getCategoryMappings());
}

/** The same reads, for stamping accounts on the server: the HSA's ids, its ticked categories, and the accounts that carry the stored charity flag. */
export function readHealthAccountIds(repo: NodeRepository): { all: Set<string>; current: string | null; medicalCategories: readonly string[]; charity: Set<string> } {
  const { pot, stored } = storedPot(repo);
  const accounts = repo.getAccounts();
  const ids = healthAccountIds(accounts, pot?.on === true, stored);
  return {
    ...ids,
    medicalCategories: pot?.on ? pot.categories : [],
    charity: new Set(accounts.filter((a) => a.maaserPot === true).map((a) => a.id)),
  };
}
