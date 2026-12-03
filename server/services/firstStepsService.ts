// server/services/firstStepsService.ts -- the first steps checklist: read the app's real state, hand it
// to the domain rules (src/domain/first-steps.ts), and keep the household's own choices in the
// existing app_settings table. No migration.
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import {
  FIRST_STEPS_KEY, applyFirstStepsChange, firstStepsFromSetting, firstStepsView, needsAccountsStep, storedFirstStepsChoice,
  type FirstStepsFacts, type FirstStepsStored, type FirstStepsView,
} from "../../src/domain/first-steps.js";
import { sideOf } from "../../src/domain/budget-income.js";
import { currentPlan } from "../../src/domain/plan-choice.js";
import { localDateIso } from "../../src/domain/period.js";
import * as readService from "./readService.js";
import { getUncategorized, getStatus } from "./connectorService.js";
import { getSetupProgress } from "./settingsService.js";
import { getPageLayout } from "./layoutService.js";

function readStored(): FirstStepsStored {
  return firstStepsFromSetting(sqliteFinanceRepository().getSetting(FIRST_STEPS_KEY));
}

function writeStored(next: FirstStepsStored): void {
  sqliteFinanceRepository().setSetting(FIRST_STEPS_KEY, JSON.stringify(next));
}

/** What the app holds right now. The interview's own "banks" step is never read: it is marked done by pressing Next with nothing connected. */
function readFacts(layoutOpened: boolean): FirstStepsFacts {
  const repo = sqliteFinanceRepository();
  const plan = currentPlan(readService.listPlans(), localDateIso());
  return {
    bankConnected: getStatus().connected,
    accountCount: readService.getAccounts().length,
    transactionCount: repo.getTransactions().length,
    waitingCount: getUncategorized().length,
    // The budget as the Budget screen reads it (a change "from a month on" included); income lines do not count.
    budgetLineCount: plan
      ? readService.getBudgetLines(plan.id).filter((l) => sideOf(l.planningCategory) === "spending" && l.amountCents > 0).length
      : 0,
    goalCount: readService.listGoals().length,
    wishCount: readService.listWishlistItems().length,
    layoutOpened,
    hiddenPages: getPageLayout().hidden,
  };
}

/** Reading never writes: a step list not yet decided is worked out from what the app holds now. */
export function getFirstSteps(): FirstStepsView {
  const stored = readStored();
  return firstStepsView(stored, readFacts(stored.layoutOpened), !!getSetupProgress().finishedAt);
}

/**
 * Decides, once, whether the bank-or-account step is on the list: a household that left setup with a
 * bank or an account never sees it; one that left with neither keeps it and sees it tick when the
 * first account arrives. Only for a card that is on, once setup is finished. Returns the value to store.
 */
function decideAccountsStep(stored: FirstStepsStored): FirstStepsStored {
  if (!stored.enabled || stored.accountsStep !== null || !getSetupProgress().finishedAt) return stored;
  return { ...stored, accountsStep: needsAccountsStep(readFacts(stored.layoutOpened)) };
}

/** The end of setup (setupService.finishSetup): the bank-or-account step is decided here. */
export function settleFirstStepsAtSetupEnd(): void {
  const stored = readStored();
  const next = decideAccountsStep(stored);
  if (next !== stored) writeStored(next);
}

/**
 * Switches the card on for a household that is setting up for the first time. Does nothing when a
 * choice is already stored, when setup is already finished, or when the household already has any
 * account or transaction (a household from before this version that never finished setup). A stored
 * value that cannot be read is not a choice, so it is replaced.
 */
export function beginFirstSteps(): void {
  const repo = sqliteFinanceRepository();
  if (storedFirstStepsChoice(repo.getSetting(FIRST_STEPS_KEY)) !== null) return;
  if (getSetupProgress().finishedAt) return;
  if (repo.getAccounts().length > 0 || repo.getTransactions().length > 0) return;
  writeStored({ ...firstStepsFromSetting(null), enabled: true });
}

/** Saves `{ enabled?, dismissed? }`. Throws the plain message, and writes nothing, for anything else. */
export function setFirstSteps(raw: unknown): void {
  const next = applyFirstStepsChange(readStored(), raw);
  if (typeof next === "string") throw new Error(next);
  // Switched on after setup: the step list is decided now, the same way as at the end of setup.
  writeStored(decideAccountsStep(next));
}

/** The person opened Settings, Pages and layout. */
export function markLayoutOpened(): void {
  const stored = readStored();
  if (stored.layoutOpened) return;
  writeStored({ ...stored, layoutOpened: true });
}
