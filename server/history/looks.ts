// What a change is compared by: plain data read from the app's records, before and after. Nothing here
// reads the request.
import { expandedBudgetLines } from "../services/budgetChangeService.js";
import { holidayService } from "../services/holidayService.js";
import { getPack } from "../services/packService.js";
import { listHealthMarks } from "../services/potService.js";
import { getHousehold, getLifestyleGroupsStored, getStarterFiling, getZelleMemoNames } from "../services/settingsService.js";
import { openRepo } from "../db/openDb.js";
import { expectedChargesStore } from "../../src/data/expected-charges.store.js";
import { yearlyCostsRepository } from "../repositories/yearlyCostsRepository.js";
import { merchantOf, renameMap } from "../../src/domain/merchants.js";
import { displayAccountName, householdPeople } from "../../src/domain/account-display.js";
import { activeFeed, feedRepository } from "../feeds/registry.js";
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import { monthsBetween } from "../../src/domain/period.js";
import type { BigMonth, Goal, GoalAccountLink } from "../../src/domain/plan-types.js";
import type { Scenario } from "../../src/domain/scenario.js";
import type { WhatIf } from "../../src/domain/what-if.js";
import type { CategorizationLogEntry } from "../../src/domain/categorizations.js";

/** One budget line as the screens read it: its every-month amount, and the months that have their own. */
export interface LineAmounts { every: number | null; months: Record<string, number> }
export interface BudgetLook {
  plans: { id: string; name: string; months: string[] }[];
  /** By budget id, then line name. */
  lines: Record<string, Record<string, LineAmounts>>;
}

export function budgetLook(): BudgetLook {
  const plans = sqliteFinanceRepository().listPlans();
  const lines: BudgetLook["lines"] = {};
  for (const plan of plans) {
    const mine = new Map<string, LineAmounts>();
    for (const row of expandedBudgetLines(plan.id)) {
      const line = mine.get(row.planningCategory) ?? { every: null, months: {} };
      if (row.period === null) line.every = row.amountCents;
      else line.months[row.period] = row.amountCents;
      mine.set(row.planningCategory, line);
    }
    lines[plan.id] = Object.fromEntries(mine);
  }
  return {
    plans: plans.map((p) => ({ id: p.id, name: p.name, months: monthsBetween(p.startDate.slice(0, 7), p.endDate.slice(0, 7)) })),
    lines,
  };
}

export const planName = (id: string): string | null => sqliteFinanceRepository().getPlan(id)?.name ?? null;

export const bigMonthLook = (id: string): BigMonth | null => sqliteFinanceRepository().getBigMonth(Number(id));

export const monthNoteLook = (planId: string, line: string, month: string): string | null =>
  sqliteFinanceRepository().listMonthNotes(planId).find((n) => n.planningCategory === line && n.month === month)?.note ?? null;

export const filingLook = (id: number): CategorizationLogEntry | null => sqliteFinanceRepository().getCategorizationLog(id);

export const scenarioLook = (id: string): Scenario | null => sqliteFinanceRepository().getScenario(id);

export function whatIfLook(id: string): { name: string; whatIf: WhatIf | null } | null {
  const scenario = scenarioLook(id);
  return scenario ? { name: scenario.name, whatIf: sqliteFinanceRepository().getWhatIf(id) } : null;
}

export const goalLook = (id: string): Goal | null => sqliteFinanceRepository().listGoals().find((g) => g.id === id) ?? null;

export const goalLinksLook = (id: string): GoalAccountLink[] =>
  sqliteFinanceRepository().listGoalAccountLinks().filter((l) => l.goalId === id);

// --- Recurring -------------------------------------------------------------------------------------

export const billLook = (id: string) => yearlyCostsRepository().getBill(Number(id));

/** Removed and replaced extras too: a change to one saves a new one and keeps the old. */
export const raiseLook = (id: string) => yearlyCostsRepository().listRaises(true).find((r) => r.id === Number(id)) ?? null;

export const chargeLook = (id: string) => expectedChargesStore(openRepo().connection()).get(Number(id));

export const calendarLook = (id: string) => holidayService().calendars().find((c) => c.id === id) ?? null;

/** The recurring marks, without the time each was saved. */
export const choicesLook = () => Object.fromEntries(sqliteFinanceRepository().listRecurringChoices().map((c) =>
  [JSON.stringify([c.payeeKey, c.accountId, c.amountCents ?? 0]), { label: c.label, choice: c.choice, cadence: c.cadence }]));

/** How each line is planned. A line with nothing chosen reads the same with a saved row or without one. */
export const categoryPlanLook = () => Object.fromEntries(sqliteFinanceRepository().getCategorySettings()
  .filter((s) => s.recurring !== null || s.pinned)
  .map((s) => [s.planningCategory, { recurring: s.recurring, pinned: s.pinned }]));

// --- Transactions ----------------------------------------------------------------------------------

/** The name the Transactions screen shows; null when the transaction is not in the data. */
export function transactionName(id: string): string | null {
  const row = openRepo().getTransaction(id);
  if (!row) return null;
  const renames = renameMap(sqliteFinanceRepository().listMerchantRenames(), { zelleByMemo: getZelleMemoNames() });
  return merchantOf(row, renames);
}

export const transactionNoteLook = (id: string): string | null =>
  sqliteFinanceRepository().listTransactionNotes().find((n) => n.sourceTransactionId === id)?.note ?? null;

export function charityMarkLook(id: string) {
  const mark = sqliteFinanceRepository().listMaaserMarks().find((m) => m.sourceTransactionId === id);
  return mark ? { kind: mark.kind, countedCents: mark.countedCents } : null;
}

export const hsaMarkLook = (id: string): string | null => listHealthMarks().find((m) => m.sourceTransactionId === id)?.kind ?? null;

/** Which transaction a saved change is about; null for one that matches by category and amount. */
export function adjustmentLook(id: string): { sourceTransactionId: string | null } | null {
  return openRepo().connection().prepare<[number], { sourceTransactionId: string | null }>(
    `SELECT CASE match_kind WHEN 'id' THEN source_transaction_id END AS sourceTransactionId
     FROM transaction_adjustments WHERE id=?`).get(Number(id)) ?? null;
}

export const mappingLook = (source: string): string | null => sqliteFinanceRepository().getCategoryMappings()[source] ?? null;

export const ruleLook = (id: number) => sqliteFinanceRepository().getCategorizationRules().find((r) => r.id === id) ?? null;

/** Every rule without its number: rules rebuilt just as they were are no change. */
export const rulesLook = () => sqliteFinanceRepository().getCategorizationRules()
  .map(({ id: _id, ...rule }) => JSON.stringify(rule)).sort();

export const renamesLook = () => Object.fromEntries(sqliteFinanceRepository().listMerchantRenames()
  .map((r) => [r.sourceName.toLowerCase(), { sourceName: r.sourceName, displayName: r.displayName }]));

export const dismissalsLook = () => Object.fromEntries(sqliteFinanceRepository().listSuggestionDismissals().map((d) => [d.id, true]));

export const packName = (id: string): string => getPack(id).name;

/** All that a starter set or pack can write. */
export const starterLook = () => ({
  mappings: sqliteFinanceRepository().getCategoryMappings(),
  rules: sqliteFinanceRepository().getCategorizationRules(),
  groups: getLifestyleGroupsStored(),
  filing: getStarterFiling(),
  pack: sqliteFinanceRepository().getSetting("starter_pack"),
});

// --- Wishes and accounts ---------------------------------------------------------------------------

export const wishLook = (id: string) => sqliteFinanceRepository().listWishlistItems().find((w) => w.id === id) ?? null;

export const wishOrderLook = () => sqliteFinanceRepository().listWishlistItems().map((w) => w.id);

export const accountLook = (id: string) => sqliteFinanceRepository().getAccounts().find((a) => a.id === id) ?? null;

/** An account's name as the lists show it. */
export const shownAccountName = (name: string): string => displayAccountName(name, householdPeople(getHousehold()));

/** Only whether a bank is linked: read here, without waiting on the bank, and nothing secret is kept. */
export const banksLinkedLook = (): boolean => activeFeed().state(feedRepository()).linked;

export const balancesLook = (): Record<string, number> =>
  Object.fromEntries(sqliteFinanceRepository().getAccountBalances().map((b) => [b.accountId, b.balanceCents]));
