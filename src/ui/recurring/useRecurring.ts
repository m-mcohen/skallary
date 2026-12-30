// src/ui/recurring/useRecurring.ts
//
// One loader for everything that shows recurring charges: the Dashboard's
// Recurring panel and the Recurring screen. It reads the
// transactions and the user's choices, prepares the rows exactly as every other
// screen does, and runs the detector with the choices applied.
//
// The choices are read on their own: if that read fails the app's own list is
// still shown, and the screen says so (a hidden charge would otherwise come back
// without a word).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  deleteRecurringChoiceUI,
  getAccountsUI,
  getCategoryMappingsUI,
  getBudgetLinesUI,
  getCategorySettingsUI,
  getMerchantRenamesUI,
  getRecurringChoicesUI,
  getTransactionAdjustmentsUI,
  getTransactionsUI,
  getZelleMemoNamesUI,
  listPlansUI,
  loadDb,
  saveRecurringChoiceUI,
  type Db,
} from "../lib/db";
import { prepareForRollup } from "../../domain/pipeline";
import { healthInputOf } from "../../domain/pots/health-pot";
import { auditAgainstBudget, detectRecurring, type BillsAudit, type RecurringSeries } from "../../domain/recurring";
import type { RecurringChoice, RecurringChoiceInput } from "../../domain/recurring-choices";
import { displayAccountName } from "../../domain/account-display";
import { linesPlannedForMonth, yearlyPlannedCategories } from "../../domain/budget";
import { getBudgetExtrasFullUI, listBillsUI } from "../lib/db-yearly";
import { planForMonth } from "../../domain/plan-choice";
import type { Account, NormalizedTxn } from "../../domain/types";
import type { TransactionAdjustment } from "../../domain/adjustments";
import type { CategorySetting } from "../../domain/category-settings";
import type { ExpectedCharge } from "../../domain/expected-charges";
import { renameMap, type MerchantRename, type RenameMap } from "../../domain/merchants";
import { listExpectedChargesUI, removeExpectedChargeUI, updateExpectedChargeUI, type ExpectedChargeInput } from "../lib/db-expected";

export interface RecurringDataLayer {
  loadDb: () => Promise<Db>;
  getTransactions: (db: Db) => Promise<NormalizedTxn[]>;
  getAccounts: (db: Db) => Promise<Account[]>;
  getAdjustments: (db: Db) => Promise<TransactionAdjustment[]>;
  getCategoryMappings: (db: Db) => Promise<Record<string, string>>;
  getCategorySettings: (db: Db) => Promise<CategorySetting[]>;
  getRecurringChoices: (db: Db) => Promise<RecurringChoice[]>;
  /** Every line the current budget plans an amount for, fixed or variable; throws when the budget cannot be read. */
  getBudgetedLines: (db: Db, month: string) => Promise<string[]>;
  /** Every line the budget plans in any month of `year`, plus categories a yearly bill covers; throws when it cannot be read. For quarterly and yearly charges. */
  getYearPlannedLines: (db: Db, year: string) => Promise<string[]>;
  saveRecurringChoice: (db: Db, choice: RecurringChoiceInput) => Promise<void>;
  deleteRecurringChoice: (db: Db, payeeKey: string, accountId: string, amountCents?: number | null) => Promise<void>;
  /** The rename list, so a charge is matched by the name the Merchant column shows. */
  getMerchantRenames: (db: Db) => Promise<MerchantRename[]>;
  getZelleMemoNames: (db: Db) => Promise<boolean>;
  /** Monthly charges the household expects but has not paid yet. */
  getExpectedCharges: (db: Db) => Promise<ExpectedCharge[]>;
  updateExpectedCharge: (id: number, input: ExpectedChargeInput) => Promise<unknown>;
  removeExpectedCharge: (id: number) => Promise<void>;
}

/** The lines the budget that holds `month` has an amount for in it. A recurring charge on any of them is planned for. */
async function getBudgetedLinesUI(db: Db, month: string): Promise<string[]> {
  const plan = planForMonth(await listPlansUI(db), month);
  if (!plan) return [];
  const lines = await getBudgetLinesUI(db, plan.id);
  return linesPlannedForMonth(lines, month);
}

async function getYearPlannedLinesUI(db: Db, year: string): Promise<string[]> {
  // Active yearly bills always count. Each month's lines come from the budget in effect that month, chosen
  // the way the monthly reader chooses (planForMonth, which falls back to the latest earlier budget).
  const plans = await listPlansUI(db);
  const out = new Set<string>(yearlyPlannedCategories(await listBillsUI(), [], year));
  const loaded = new Map<string, Promise<[Awaited<ReturnType<typeof getBudgetLinesUI>>, Awaited<ReturnType<typeof getBudgetExtrasFullUI>>]>>();
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, "0")}`;
    const plan = planForMonth(plans, month);
    if (!plan) continue;
    if (!loaded.has(plan.id)) loaded.set(plan.id, Promise.all([getBudgetLinesUI(db, plan.id), getBudgetExtrasFullUI(db, plan.id)]));
    const [lines, extras] = await loaded.get(plan.id)!;
    for (const c of linesPlannedForMonth(lines, month)) out.add(c);
    for (const c of yearlyPlannedCategories([], extras.bigMonths.filter((x) => x.month === month), year)) out.add(c);
  }
  return [...out];
}

export const defaultRecurringDataLayer: RecurringDataLayer = {
  loadDb,
  getTransactions: getTransactionsUI,
  getAccounts: getAccountsUI,
  getAdjustments: getTransactionAdjustmentsUI,
  getCategoryMappings: getCategoryMappingsUI,
  getCategorySettings: getCategorySettingsUI,
  getRecurringChoices: getRecurringChoicesUI,
  getBudgetedLines: getBudgetedLinesUI,
  getYearPlannedLines: getYearPlannedLinesUI,
  saveRecurringChoice: saveRecurringChoiceUI,
  deleteRecurringChoice: deleteRecurringChoiceUI,
  getMerchantRenames: getMerchantRenamesUI,
  getZelleMemoNames: getZelleMemoNamesUI,
  getExpectedCharges: () => listExpectedChargesUI(),
  updateExpectedCharge: updateExpectedChargeUI,
  removeExpectedCharge: removeExpectedChargeUI,
};

export interface RecurringData {
  series: RecurringSeries[];
  /** Account id -> the name shown on screen. */
  accountNames: Record<string, string>;
  choices: RecurringChoice[];
  /** True when the choices could not be read: the list is the app's own. */
  choicesUnavailable: boolean;
  audit: BillsAudit;
  asOf: string;
  /** The prepared transactions and mapping the series came from, for matching expected charges to payments. */
  prepared: NormalizedTxn[];
  mapping: Record<string, string>;
  renames: RenameMap;
  /** Expected charges, active ones only. */
  expected: ExpectedCharge[];
  /** True when the expected charges could not be read. */
  expectedUnavailable: boolean;
}

export type RecurringPhase = "loading" | "unavailable" | "ready";

/** `refreshKey`: a new value re-reads everything, as after a charge is added elsewhere on the screen. */
export function useRecurring(dataLayer: Partial<RecurringDataLayer> | undefined, asOf: string, refreshKey: unknown = 0) {
  const deps = useMemo<RecurringDataLayer>(() => ({ ...defaultRecurringDataLayer, ...dataLayer }), [dataLayer]);
  const dbRef = useRef<Db | null>(null);
  const [phase, setPhase] = useState<RecurringPhase>("loading");
  const [data, setData] = useState<RecurringData | null>(null);

  const reload = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    const [txns, accounts, adjustments, mapping, settings, choices, budgeted, yearPlanned, renames, zelle, expected] = await Promise.all([
      deps.getTransactions(db),
      deps.getAccounts(db),
      deps.getAdjustments(db),
      deps.getCategoryMappings(db),
      deps.getCategorySettings(db),
      deps.getRecurringChoices(db).catch(() => null),
      // Unreadable: the check falls back to the fixed-cost lines alone, as it always did.
      deps.getBudgetedLines(db, asOf.slice(0, 7)).catch(() => null),
      // Quarterly and yearly charges are checked against the whole year; unreadable, they fall back to the month check.
      deps.getYearPlannedLines(db, asOf.slice(0, 4)).catch(() => []),
      // Extras: with no renames a charge is matched by the bank's name; with no expected charges the list is as before.
      deps.getMerchantRenames(db).catch(() => [] as MerchantRename[]),
      deps.getZelleMemoNames(db).catch(() => false),
      deps.getExpectedCharges(db).catch(() => null),
    ]);
    // The server already ran the rules and the pair matcher on these rows. The HSA reads the stamps on the accounts.
    const prepared = prepareForRollup(txns, adjustments, [], mapping, healthInputOf(accounts, mapping));
    const series = detectRecurring(prepared, mapping, asOf, choices ?? []);
    const recurringCategories = settings.filter((s) => s.recurring === true).map((s) => s.planningCategory);
    setData({
      series,
      accountNames: Object.fromEntries(accounts.map((a) => [a.id, displayAccountName(a.name)])),
      choices: choices ?? [],
      choicesUnavailable: choices == null,
      audit: auditAgainstBudget(series, recurringCategories, budgeted, yearPlanned),
      asOf,
      prepared,
      mapping,
      renames: renameMap(renames, { zelleByMemo: zelle }),
      expected: expected ?? [],
      expectedUnavailable: expected == null,
    });
  }, [deps, asOf]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const db = await deps.loadDb();
        if (cancelled) return;
        dbRef.current = db;
        await reload();
        if (!cancelled) setPhase("ready");
      } catch {
        if (!cancelled) setPhase("unavailable");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deps, reload, refreshKey]);

  /** Save a choice, then re-read so every list agrees with it. Throws the server's words. */
  const save = useCallback(
    async (choice: RecurringChoiceInput) => {
      if (!dbRef.current) return;
      await deps.saveRecurringChoice(dbRef.current, choice);
      await reload();
    },
    [deps, reload]
  );

  /** Show again: delete a choice, then re-read. */
  const remove = useCallback(
    async (payeeKey: string, accountId: string, amountCents: number | null = null) => {
      if (!dbRef.current) return;
      await deps.deleteRecurringChoice(dbRef.current, payeeKey, accountId, amountCents);
      await reload();
    },
    [deps, reload]
  );

  /** Re-read everything, as after an expected charge is changed or removed. */
  const refresh = useCallback(async () => {
    await reload();
  }, [reload]);

  return { phase, data, save, remove, refresh, deps };
}
