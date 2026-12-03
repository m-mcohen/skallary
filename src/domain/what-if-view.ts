// src/domain/what-if-view.ts -- the What if screen as numbers, shared by the screen
// (src/ui/what-if/WhatIfSection.tsx) and `skl what-if check` (GET /api/what-if-check), so the
// two cannot drift: the one list with its switches, the salary ladder, the verdict and the
// runway line. Pure: today is passed in.
import { computeRunway, drawableLiquidCents } from "./runway";
import { cashForecast } from "./cash-forecast";
import { addMonths } from "./scenario";
import { taxSetUpNeeded } from "./tax";
import {
  ladderGoalsFrom,
  normalMonthCents,
  salaryVerdict,
  verdictText,
  whatIfLadder,
  whatIfList,
  type LadderGoal,
  type ListRow,
  type SalaryVerdict,
  type WhatIf,
  type WhatIfLadder,
} from "./what-if";
import type { LifestyleGroup } from "./lifestyle-groups";
import type { SalaryAssumptions } from "./salary";
import type { Account, NormalizedTxn } from "./types";
import type { AccountBalance, BudgetLine, Goal, GoalAccountLink, RunwayResult } from "./plan-types";

/** What the What if screen reads, as it reads it. */
export interface WhatIfReads {
  lines: BudgetLine[];
  assumptions: SalaryAssumptions;
  goals: Goal[];
  accounts: Account[];
  balances: AccountBalance[];
  links: GoalAccountLink[];
  txns: NormalizedTxn[];
  /** The saved lifestyle groups, or null for the starter groups. */
  savedGroups: LifestyleGroup[] | null;
}

/** The screen's working inputs, worked out once from its reads. */
export interface WhatIfInputs {
  lines: BudgetLine[];
  assumptions: SalaryAssumptions;
  lifestyleGroups?: LifestyleGroup[];
  /** Every active goal whose cost has not started, with its saving a month as set up on Goals. */
  goals: LadderGoal[];
  /** The goals as stored, for the planned costs the what-if carries. */
  rawGoals: Goal[];
  /** Goals whose ongoing cost has started: in the budget already. */
  startedGoals: { id: string; name: string }[];
  drawableCents: number;
}

export function whatIfInputs(r: WhatIfReads, today: string): WhatIfInputs {
  const active = r.goals.filter((g) => !g.archivedAt);
  return {
    lines: r.lines,
    assumptions: r.assumptions,
    lifestyleGroups: r.savedGroups ?? undefined,
    goals: ladderGoalsFrom(r.goals, { accounts: r.accounts, balances: r.balances, links: r.links, txns: r.txns }, today),
    rawGoals: r.goals,
    startedGoals: active.filter((g) => g.ongoingStartedPeriod).map((g) => ({ id: g.id, name: g.name })),
    drawableCents: drawableLiquidCents(r.accounts, r.balances),
  };
}

export interface WhatIfView {
  /** The month every change counts from. */
  nextMonth: string;
  list: ListRow[];
  ladder: WhatIfLadder;
  /** Until the tax step is set up, the screen shows a set-up card instead of the verdict and ladder. */
  taxSetUpNeeded: boolean;
  /** The verdict, when a yearly salary applies (the what-if's own, else the current one it keeps). */
  verdict: { text: string; short: boolean; whose: "own" | "current"; figures: SalaryVerdict } | null;
  /** The Forecast screen's runway under this what-if. */
  runway: RunwayResult;
  /** The usual month's budget before the changes. */
  budgetBeforeCents: number;
}

export function whatIfView(w: WhatIf, inputs: WhatIfInputs, today: string): WhatIfView {
  const nextMonth = addMonths(today.slice(0, 7), 1);
  const ladder = whatIfLadder(w, inputs.lines, inputs.goals, nextMonth, inputs.assumptions, inputs.lifestyleGroups);
  const current = inputs.assumptions.currentSalary;
  const gross = w.salaryGrossAnnualCents ?? (current?.kind === "gross" ? current.grossAnnualCents : null);
  let verdict: WhatIfView["verdict"] = null;
  if (gross !== null && gross > 0) {
    // With no salary of its own the what-if keeps the user's current salary, so the user's firm tax
    // figures from Settings apply; a what-if's own salary is estimated.
    const whose = w.salaryGrossAnnualCents === null ? "current" : "own";
    const figures = salaryVerdict(ladder, gross, inputs.assumptions, { whatIf: w, baseLines: inputs.lines, currentSalary: whose === "current" });
    verdict = { text: verdictText(figures, whose), short: !figures.covered, whose, figures };
  }
  return {
    nextMonth,
    list: whatIfList(w, inputs.goals),
    ladder,
    taxSetUpNeeded: taxSetUpNeeded(inputs.assumptions),
    verdict,
    runway: computeRunway(inputs.drawableCents, cashForecast({ budgetLines: inputs.lines, asOfDate: today, assumptions: inputs.assumptions, whatIf: w, goals: inputs.rawGoals })),
    budgetBeforeCents: normalMonthCents(inputs.lines, nextMonth),
  };
}
