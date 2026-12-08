// src/domain/first-steps.ts -- the first steps checklist on the Dashboard (design 1D).
//
// Each step ticks itself from the app's real state, worked out here; nothing is ticked by hand. The
// facts are counts the server reads from the data; the stored value is only what the household
// chose (switched on, hid the card) and two marks that are not visible in the data: whether the
// Pages and layout tab has been opened, and whether the bank-or-account step is on this household's
// list.
export const FIRST_STEPS_KEY = "first_steps";

export type FirstStepId = "accounts" | "file" | "budget" | "goal" | "layout";

export interface FirstStepsStored {
  enabled: boolean;
  dismissed: boolean;
  layoutOpened: boolean;
  /** Whether the bank-or-account step is on this household's list; null until it is decided. */
  accountsStep: boolean | null;
}

export interface FirstStepsFacts {
  bankConnected: boolean;
  accountCount: number;
  transactionCount: number;
  waitingCount: number;
  /** Spending lines with an amount, as the Budget screen reads them. */
  budgetLineCount: number;
  goalCount: number;
  wishCount: number;
  layoutOpened: boolean;
  hiddenPages: readonly string[];
}

export interface FirstStep {
  id: FirstStepId;
  label: string;
  href: string;
  done: boolean;
}

export interface FirstStepsView {
  /** The card is drawn. */
  show: boolean;
  enabled: boolean;
  dismissed: boolean;
  steps: FirstStep[];
  doneCount: number;
}

const NOTHING_SAVED: FirstStepsStored = { enabled: false, dismissed: false, layoutOpened: false, accountsStep: null };

/** The household's stored choice, or null when nothing is stored or what is stored cannot be read. */
export function storedFirstStepsChoice(raw: string | null): FirstStepsStored | null {
  if (raw === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return {
    enabled: o.enabled === true,
    dismissed: o.dismissed === true,
    layoutOpened: o.layoutOpened === true,
    accountsStep: typeof o.accountsStep === "boolean" ? o.accountsStep : null,
  };
}

/** Read the stored value. Nothing saved, or junk, reads as "never switched on". */
export function firstStepsFromSetting(raw: string | null): FirstStepsStored {
  return storedFirstStepsChoice(raw) ?? { ...NOTHING_SAVED };
}

/** The bank-or-account step is on the list only when no bank is connected and no account exists. */
export function needsAccountsStep(facts: FirstStepsFacts): boolean {
  return !facts.bankConnected && facts.accountCount === 0;
}

export function firstSteps(facts: FirstStepsFacts, includeAccounts: boolean): FirstStep[] {
  const steps: FirstStep[] = [];
  const pageShown = (id: string) => !facts.hiddenPages.includes(id);
  if (includeAccounts) {
    steps.push({
      id: "accounts",
      label: "Link a bank or add an account",
      href: "#/settings/connection",
      done: facts.bankConnected || facts.accountCount > 0,
    });
  }
  // With no transactions at all, nothing is waiting, but nothing has been filed either.
  if (pageShown("transactions")) {
    steps.push({
      id: "file",
      label: "File the transactions waiting for a category",
      href: "#/transactions/needs-category",
      done: facts.transactionCount > 0 && facts.waitingCount === 0,
    });
  }
  if (pageShown("budget")) {
    // Until the budget is set up, the link opens Set up budget; afterwards it only opens Budget.
    const done = facts.budgetLineCount > 0;
    steps.push({ id: "budget", label: "Set up your budget", href: done ? "#/budget/month" : "#/budget/month?setup=1", done });
  }
  if (pageShown("goals")) {
    steps.push({ id: "goal", label: "Add a goal or a wish-list item", href: "#/goals/goals", done: facts.goalCount + facts.wishCount > 0 });
  }
  steps.push({ id: "layout", label: "Choose your pages and Dashboard cards", href: "#/settings/layout", done: facts.layoutOpened });
  return steps;
}

export function firstStepsView(stored: FirstStepsStored, facts: FirstStepsFacts, setupFinished: boolean): FirstStepsView {
  const steps = firstSteps(facts, stored.accountsStep ?? needsAccountsStep(facts));
  const doneCount = steps.filter((s) => s.done).length;
  return {
    show: setupFinished && stored.enabled && !stored.dismissed && doneCount < steps.length,
    enabled: stored.enabled,
    dismissed: stored.dismissed,
    steps,
    doneCount,
  };
}

/**
 * A change from the screen or the command line: `{ enabled?, dismissed? }`. Switching on also brings
 * the card back after it was hidden. Returns the plain refusal when the value is anything else.
 */
export function applyFirstStepsChange(stored: FirstStepsStored, raw: unknown): FirstStepsStored | string {
  const refusal = "First steps are either shown or hidden.";
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refusal;
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length === 0 || keys.some((k) => k !== "enabled" && k !== "dismissed")) return refusal;
  if ((o.enabled !== undefined && typeof o.enabled !== "boolean") || (o.dismissed !== undefined && typeof o.dismissed !== "boolean")) return refusal;
  const next = { ...stored };
  if (o.enabled !== undefined) {
    next.enabled = o.enabled as boolean;
    if (next.enabled) next.dismissed = false;
  }
  if (o.dismissed !== undefined) next.dismissed = o.dismissed as boolean;
  return next;
}
