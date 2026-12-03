// server/services/firstStepsService.ts -- the first steps checklist: read the app's real state, hand it
// to the domain rules (src/domain/first-steps.ts), and keep the household's own choices in the
// existing app_settings table. No migration.
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import {
  FIRST_STEPS_KEY, applyFirstStepsChange, firstStepsFromSetting, firstStepsView, needsAccountsStep,
  type FirstStepsFacts, type FirstStepsStored, type FirstStepsView,
} from "../../src/domain/first-steps.js";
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
    budgetLineCount: plan ? repo.getBudgetLines(plan.id).filter((l) => l.amountCents > 0).length : 0,
    goalCount: readService.listGoals().length,
    wishCount: readService.listWishlistItems().length,
    layoutOpened,
    hiddenPages: getPageLayout().hidden,
  };
}

export function getFirstSteps(): FirstStepsView {
  const stored = readStored();
  const facts = readFacts(stored.layoutOpened);
  const setupFinished = !!getSetupProgress().finishedAt;
  // Decided once: a household that left setup with a bank or an account never sees the step; one
  // that left with neither keeps it and sees it tick when the first account arrives.
  if (setupFinished && stored.enabled && stored.accountsStep === null) {
    stored.accountsStep = needsAccountsStep(facts);
    writeStored(stored);
  }
  return firstStepsView(stored, facts, setupFinished);
}

/**
 * Switches the card on for a household that is setting up for the first time. Does nothing when
 * anything is already stored, or when setup is already finished: a household that finished before
 * this version never sees the card unless it switches it on.
 */
export function beginFirstSteps(): void {
  if (sqliteFinanceRepository().getSetting(FIRST_STEPS_KEY) !== null) return;
  if (getSetupProgress().finishedAt) return;
  writeStored({ ...firstStepsFromSetting(null), enabled: true });
}

/** Saves `{ enabled?, dismissed? }`. Throws the plain message, and writes nothing, for anything else. */
export function setFirstSteps(raw: unknown): void {
  const next = applyFirstStepsChange(readStored(), raw);
  if (typeof next === "string") throw new Error(next);
  writeStored(next);
}

/** The person opened Settings, Pages and layout. */
export function markLayoutOpened(): void {
  const stored = readStored();
  if (stored.layoutOpened) return;
  writeStored({ ...stored, layoutOpened: true });
}
