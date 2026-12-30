// server/services/potService.ts -- the HSA's settings, account, limits, marks and ledger.
//
// This file never works out which accounts are the HSA's or what a row is to it. The stored rows
// are read through healthAccounts.ts (the one reader), rows are prepared once the way the screens
// prepare them, and the ledger and the mark check read the roles the prepare functions wrote.
// Checks on an account being picked read the account as stored (getAccountsManage), never the
// list that has been through withPotAccount.
import * as readService from "./readService.js";
import * as connectorService from "./connectorService.js";
import { healthInputOnRead } from "./healthAccounts.js";
import { potsStore, type PotsStore } from "../../src/data/pots.store.js";
import { openRepo } from "../db/openDb.js";
import { prepareTransactions } from "../../src/domain/pipeline.js";
import { localDateIso } from "../../src/domain/period.js";
import {
  HEALTH_POT_ID, HEALTH_POT_KIND, cleanHealthMark, cleanHealthPot, cleanYearLimit, healthFlagProblem,
  healthLedger, healthLedgerRoleOf, healthRoleTakesMark,
  type HealthLedger, type HealthMark, type HealthPot, type YearLimit,
} from "../../src/domain/pots/health-pot.js";
import type { NormalizedTxn } from "../../src/domain/types.js";

export interface HealthPotState {
  pot: HealthPot | null;
  /** The account in use now. */
  accountId: string | null;
  /** Why the account in use does not read as the HSA's right now, in plain words; else null. */
  accountProblem: string | null;
  earlierAccountIds: string[];
  limits: YearLimit[];
}

const UNKNOWN_ACCOUNT = "Unknown account.";

function store(): PotsStore {
  return potsStore(openRepo().connection());
}
const now = () => new Date().toISOString();

function storedPot(s: PotsStore): HealthPot | null {
  const row = s.getPot(HEALTH_POT_ID);
  if (!row) return null;
  const settings = (row.settings ?? {}) as { categories?: unknown };
  const cleaned = cleanHealthPot({ on: row.on, name: row.name, startMonth: row.startMonth, categories: settings.categories });
  return typeof cleaned === "string" ? null : cleaned;
}

export function getHealthPotState(): HealthPotState {
  const s = store();
  const pot = storedPot(s);
  const rows = s.potAccounts(HEALTH_POT_ID);
  const current = rows.find((r) => r.current)?.accountId ?? null;
  let accountProblem: string | null = null;
  if (current !== null) {
    const stored = readService.getAccountsManage().find((a) => a.id === current);
    accountProblem = stored ? healthFlagProblem(stored) : UNKNOWN_ACCOUNT;
  }
  return {
    pot,
    accountId: current,
    accountProblem,
    earlierAccountIds: rows.filter((r) => !r.current).map((r) => r.accountId),
    limits: s.yearLimits(HEALTH_POT_ID).map(({ year, limitCents, confirmed }) => ({ year, limitCents, confirmed })),
  };
}

/** Throws the plain message when this stored account cannot be the HSA's. */
function checkAccount(accountId: unknown): string {
  if (typeof accountId !== "string" || !accountId) throw new Error(UNKNOWN_ACCOUNT);
  const stored = readService.getAccountsManage().find((a) => a.id === accountId);
  if (!stored) throw new Error(UNKNOWN_ACCOUNT);
  const problem = healthFlagProblem(stored);
  if (problem) throw new Error(problem);
  return accountId;
}

const toStored = (pot: HealthPot) => ({
  id: HEALTH_POT_ID, kind: HEALTH_POT_KIND, name: pot.name, on: pot.on, startMonth: pot.startMonth, settings: { categories: pot.categories },
});

/**
 * Saves the settings, and with an `accountId` key in the body the account in use, together or not at
 * all. Everything is checked before anything is written.
 */
export function saveHealthPot(raw: unknown): HealthPotState {
  const pot = cleanHealthPot(raw);
  if (typeof pot === "string") throw new Error(pot);
  const body = raw as Record<string, unknown>;
  const hasAccount = Object.prototype.hasOwnProperty.call(body, "accountId");
  const accountId = hasAccount && body.accountId !== null ? checkAccount(body.accountId) : null;
  const s = store();
  if (hasAccount) s.savePotWithCurrentAccount(toStored(pot), accountId, now());
  else s.savePot(toStored(pot), now());
  return getHealthPotState();
}

/** Changes the account in use. The one that was in use stays as an earlier account; nothing is deleted. */
export function setHealthAccount(accountId: unknown): HealthPotState {
  const id = accountId === null ? null : checkAccount(accountId);
  const s = store();
  if (!s.getPot(HEALTH_POT_ID)) throw new Error("Save the HSA's settings first.");
  s.setCurrentPotAccount(HEALTH_POT_ID, id, now());
  return getHealthPotState();
}

/** Removes one earlier account for good. */
export function forgetHealthAccount(accountId: string): HealthPotState {
  const s = store();
  const row = s.potAccounts(HEALTH_POT_ID).find((r) => r.accountId === accountId);
  if (!row) throw new Error(UNKNOWN_ACCOUNT);
  if (row.current) throw new Error("This is the HSA's account now. Choose another account first.");
  s.forgetPotAccount(HEALTH_POT_ID, accountId);
  return getHealthPotState();
}

export function setHealthLimit(year: unknown, limitCents: unknown): HealthPotState {
  const limit = cleanYearLimit(year, limitCents);
  if (typeof limit === "string") throw new Error(limit);
  const s = store();
  if (!s.getPot(HEALTH_POT_ID)) throw new Error("Save the HSA's settings first.");
  s.setYearLimit({ potId: HEALTH_POT_ID, ...limit });
  return getHealthPotState();
}

export function listHealthMarks(): HealthMark[] {
  return store().potMarks(HEALTH_POT_ID).map((m) => ({ sourceTransactionId: m.sourceTransactionId, kind: m.kind as HealthMark["kind"], updatedAt: m.updatedAt }));
}

/** The rows prepared once, the way the screens prepare them, with the HSA's input. */
function preparedRows(): { prepared: NormalizedTxn[]; accounts: ReturnType<typeof readService.getAccounts> } {
  const accounts = readService.getAccounts();
  const prepared = prepareTransactions(readService.getTransactions(), {
    rules: connectorService.getRules(),
    adjustments: readService.getTransactionAdjustments(),
    accounts,
    mapping: readService.getCategoryMappings(),
    health: healthInputOnRead(),
  });
  return { prepared, accounts };
}

export function getHealthLedger(today?: string): HealthLedger | null {
  const pot = storedPot(store());
  if (!pot) return null;
  const day = today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : localDateIso();
  const { prepared, accounts } = preparedRows();
  return healthLedger({ prepared, accounts, pot, limits: getHealthPotState().limits, marks: listHealthMarks(), today: day });
}

export function saveHealthMark(id: string, raw: unknown): void {
  const mark = cleanHealthMark(id, raw);
  if (typeof mark === "string") throw new Error(mark);
  const row = preparedRows().prepared.find((t) => t.sourceTransactionId === mark.sourceTransactionId);
  if (!row || !healthRoleTakesMark(healthLedgerRoleOf(row))) throw new Error("This row has nothing to do with the HSA.");
  store().setPotMark({ potId: HEALTH_POT_ID, ...mark }, now());
}

export function deleteHealthMark(id: string): void {
  store().deletePotMark(HEALTH_POT_ID, id);
}
