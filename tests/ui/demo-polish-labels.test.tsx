// @vitest-environment jsdom
// tests/ui/demo-polish-labels.test.tsx
//
// Display and wording fixes from the demo-readiness polish round: which months the Dashboard's average
// covers, why three budget totals differ, a recurring charge on a variable line, repeated words, and the
// browser tab title. Invented figures only; no figure here changes, only what the screen says about it.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import DashboardSection from "../../src/ui/DashboardSection";
import BillsSection from "../../src/ui/BillsSection";
import BudgetMonth from "../../src/ui/budget/BudgetMonth";
import EquationBar from "../../src/ui/shell/EquationBar";
import GoalCard from "../../src/ui/goals/GoalCard";
import GoalsSection, { type GoalsDataLayer } from "../../src/ui/GoalsSection";
import AppShell from "../../src/ui/shell/AppShell";
import { goalFunding, goalStatus } from "../../src/domain/goals";
import { auditAgainstBudget, detectRecurring } from "../../src/domain/recurring";
import { linesPlannedForMonth } from "../../src/domain/budget";
import { helpFor } from "../../src/help";
import type { HeadState } from "../../src/ui/lib/useMastheadSummary";
import type { MonthEquation } from "../../src/domain/equation";
import type { Goal } from "../../src/domain/plan-types";
import type { NormalizedTxn } from "../../src/domain/types";
import { makeBudgetLayer, PLAN, TODAY } from "./budget-fixtures";

afterEach(cleanup);

// ---- Item 1 and 2: the Dashboard tiles --------------------------------------------------------------

const summary = {
  reading: { drawableCents: 7500000, burnCents: 446660, runwayMonths: 10.7, crossPeriod: "2027-08", series: [{ period: "2026-09", cents: 7500000 }] },
  baselineSeries: null,
  scenarioLabel: null,
  heldBackCents: 1800000,
  recurringCents: 317500,
  variableCents: 129160,
  accountCount: 7,
  uncategorizedCount: 0,
  ruleCount: 100,
  lastSyncedAt: "2026-09-02T14:07:00-04:00",
  trailingCents: 459571,
  trailingWindow: ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"],
  lastSeedAt: "2026-09-02T14:07:00-04:00",
  reseedDue: false,
} as unknown as HeadState;
const props = { summary, planId: "p1", onChanged: () => {} };

describe("the Dashboard average tile names its months", () => {
  test("it says it is 12 full months and which ones, so it is not read as the Compare periods card's Last 12 months", () => {
    render(<DashboardSection {...props} />);
    expect(screen.getByTestId("dash-trailing-months").textContent).toBe("12 full months: Dec 2025 to Nov 2026");
  });

  test("a shorter history names the months it has", () => {
    render(<DashboardSection {...props} summary={{ ...summary, trailingWindow: ["2026-10", "2026-11"] } as HeadState} />);
    expect(screen.getByTestId("dash-trailing-months").textContent).toBe("2 full months: Oct 2026 to Nov 2026");
  });

  test("with no window known yet there is no line", () => {
    render(<DashboardSection {...props} summary={{ ...summary, trailingWindow: undefined } as HeadState} />);
    expect(screen.queryByTestId("dash-trailing-months")).toBeNull();
  });

  test("the help says how it differs from the card", () => {
    const text = JSON.stringify(helpFor("dashboard", null));
    expect(text).toMatch(/not the Compare periods card's Last 12 months/);
  });
});

describe("the three budget totals say what they cover", () => {
  test("the Dashboard's Monthly budget, Fixed costs and Variable costs tiles say they are a usual month", () => {
    render(<DashboardSection {...props} />);
    expect(screen.getByTestId("dash-usual-burn").textContent).toMatch(/^A usual month, charity included\. The top bar shows this month's\.$/);
    expect(screen.getByTestId("dash-usual-recurring").textContent).toBe("A usual month");
    expect(screen.getByTestId("dash-usual-variable").textContent).toMatch(/^A usual month, without one-month changes or big months$/);
  });

  test("the Budget screen says its totals are this month's, and why the other two differ", async () => {
    const { layer } = makeBudgetLayer();
    render(<BudgetMonth planId={PLAN.id} dataLayer={layer} today={TODAY} />);
    const note = await screen.findByTestId("budget-totals-note");
    expect(note.textContent).toContain("October 2026 alone");
    expect(note.textContent).toContain("one-month changes and big months");
    expect(note.textContent).toContain("less the charity put away");
  });

  test("the top bar names its budget as this month's, or the year's", () => {
    const MONTH: MonthEquation = {
      kind: "month", month: "2027-01", day: 13, daysInMonth: 31, noSalaryMonth: null,
      bankCents: 900000, maaserCents: 90000, budgetCents: 560000, leftOverCents: 250000,
      spentSoFarCents: 240000, spentAgainstCents: 550000, bigMonths: [],
    };
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
    render(<EquationBar equation={{ month: MONTH, year: null, paySteps: { monthly: [], yearly: [], estimated: { monthly: false, yearly: false } } } as never} />);
    expect(screen.getByTestId("eq-budget").textContent).toContain("this month's budget");
  });
});

// ---- Item 3: a charge on a variable line is not missing a line -------------------------------------

const run = (payee: string, dates: string[], cents: number, sourceCategory: string): NormalizedTxn[] =>
  dates.map((date, i) => ({
    sourceTransactionId: `${payee}-${i}`, accountId: "a1", date, amountCents: -cents, sourceCategory,
    merchant: null, isTransfer: false, sourceUpdatedAt: null, payee,
  })) as NormalizedTxn[];
const months = ["2026-03-15", "2026-04-15", "2026-05-15", "2026-06-15", "2026-07-15", "2026-08-15"];
const accounts = [{ id: "a1", name: "PERSONAL CHECKING (0404)", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }];
const billsLayer = (over: Record<string, unknown> = {}) => ({
  loadDb: async () => ({ base: "" }),
  getAccounts: async () => accounts,
  getTransactions: async () => [...run("Netflix", months, 1500, "Subscriptions"), ...run("Lakeside Gym", months, 4500, "Fitness")],
  getRules: async () => [],
  getAdjustments: async () => [],
  getCategoryMappings: async () => ({}),
  getCategorySettings: async () => [{ planningCategory: "Subscriptions", recurring: false, recurringSource: "auto", pinned: false }],
  getRecurringChoices: async () => [],
  getBudgetedLines: async () => ["Subscriptions"],
  saveRecurringChoice: async () => {},
  deleteRecurringChoice: async () => {},
  ...over,
});

describe("a recurring charge on a variable budget line", () => {
  test("domain: a line that is planned for, fixed or not, is not unbudgeted; a charge with no line still is", () => {
    const series = detectRecurring([...run("Netflix", months, 1500, "Subscriptions"), ...run("Lakeside Gym", months, 4500, "Fitness")], {});
    const audit = auditAgainstBudget(series, [], ["Subscriptions"]);
    expect(audit.unbudgetedSeries.map((s) => s.label)).toEqual(["Lakeside Gym"]);
    // Without the planned lines it behaves as before: only fixed lines count.
    expect(auditAgainstBudget(series, []).unbudgetedSeries).toHaveLength(2);
  });

  test("screen: Netflix on a variable Subscriptions line is not listed; the gym with no line is", async () => {
    render(<BillsSection dataLayer={billsLayer()} asOfDate="2026-09-10" />);
    const box = await screen.findByTestId("audit-unbudgeted");
    expect(box.textContent).toContain("Recurring charges your budget has no line for");
    expect(box.textContent).toContain("Lakeside Gym");
    expect(box.textContent).not.toContain("Netflix");
    expect(box.textContent).toContain("as a fixed cost or a variable one");
  });

  test("screen: when the budget cannot be read the check falls back to the fixed lines, as before", async () => {
    render(<BillsSection dataLayer={billsLayer({ getBudgetedLines: async () => { throw new Error("down"); } })} asOfDate="2026-09-10" />);
    const box = await screen.findByTestId("audit-unbudgeted");
    expect(box.textContent).toContain("Netflix");
  });

  test("screen: when every charge has a line, it says so", async () => {
    render(<BillsSection dataLayer={billsLayer({ getBudgetedLines: async () => ["Subscriptions", "Fitness"] })} asOfDate="2026-09-10" />);
    const box = await screen.findByTestId("audit-unbudgeted");
    expect(within(box).getByText("Every recurring charge has a line on your budget.")).toBeTruthy();
  });
});

// ---- Item 4: repeated words -------------------------------------------------------------------------

describe("words said once", () => {
  test("a narrow top bar, opened, says planned left over once", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    const MONTH: MonthEquation = {
      kind: "month", month: "2027-01", day: 13, daysInMonth: 31, noSalaryMonth: null,
      bankCents: 900000, maaserCents: 90000, budgetCents: 560000, leftOverCents: 250000,
      spentSoFarCents: 240000, spentAgainstCents: 550000, bigMonths: [],
    };
    render(<EquationBar equation={{ month: MONTH, year: null, paySteps: { monthly: [], yearly: [], estimated: { monthly: false, yearly: false } } } as never} />);
    fireEvent.click(screen.getByRole("button", { name: /planned left over/ }));
    expect(screen.getByTestId("eq-budget")).toBeTruthy();
    expect(screen.getByTestId("equation-bar").textContent!.split("planned left over").length - 1).toBe(1);
  });

  const goal: Goal = { id: "g1", name: "Retirement", goalType: "retirement", targetAmountCents: 100_000_000, targetDate: "2050-01-01", priority: 0, currentAmountCents: 0, plannedMonthlyCents: 0, notes: "", archivedAt: null };
  const card = (g: Goal) => {
    render(
      <GoalCard status={goalStatus(g, 0, "2026-09-30")} funding={goalFunding(g, [], [], [])} accountsAvailable busy={false}
        onEdit={vi.fn()} onAccounts={vi.fn()} onArchive={vi.fn()} onUnarchive={vi.fn()} onDelete={vi.fn()} />,
    );
  };

  test("a goal named for its kind does not say it twice; a renamed one keeps the kind", () => {
    card(goal);
    expect(document.querySelector('[data-slot="card-description"]')).toBeNull();
    expect(screen.getAllByText("Retirement")).toHaveLength(1);
    cleanup();
    card({ ...goal, name: "Our later years" });
    expect(document.querySelector('[data-slot="card-description"]')?.textContent).toBe("Retirement");
  });

  test("the Goals page has no heading that repeats the title and the tab", async () => {
    const layer = { loadDb: async () => { throw new Error("down"); } } as unknown as GoalsDataLayer;
    render(<GoalsSection dataLayer={layer} />);
    await waitFor(() => expect(screen.getByText(/Not connected|Couldn't load|No goals/)).toBeTruthy());
    expect(screen.queryByRole("heading", { name: "Goals" })).toBeNull();
  });
});

describe("the browser tab title", () => {
  beforeEach(() => {
    window.location.hash = "";
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.location.hash = "";
  });

  test("each page is named, then Skallary", async () => {
    window.location.hash = "#/forecast";
    render(<AppShell />);
    await waitFor(() => expect(document.title).toBe("Forecast \u00b7 Skallary"));
    cleanup();
    window.location.hash = "#/goals/wishlist";
    render(<AppShell />);
    await waitFor(() => expect(document.title).toBe("Goals \u00b7 Skallary"));
  });
});

// ---- Item 5: the help line --------------------------------------------------------------------------

describe("the Dashboard help", () => {
  test("Left over so far says the top bar's planned left over is the plan", () => {
    expect(JSON.stringify(helpFor("dashboard", null))).toMatch(/planned left over, which is the plan/);
  });
});

// ---- Codex review fixes: coverage is month-aware, fixed marks do not hide a $0 line, the year label is true ----

describe("the recurring check resolves each line for the month checked", () => {
  const b = (planningCategory: string, period: string | null, amountCents: number) => ({ planId: "p", planningCategory, period, amountCents });

  test("a $0 usual line with a $15 October-only amount does not cover December", () => {
    const lines = [b("Subscriptions", null, 0), b("Subscriptions", "2026-10", 1500), b("Fitness", null, 4500)];
    expect(linesPlannedForMonth(lines, "2026-12")).toEqual(["Fitness"]);
    expect(linesPlannedForMonth(lines, "2026-10")).toEqual(["Subscriptions", "Fitness"]);
  });

  test("a positive usual amount overridden to $0 for the month does not cover it", () => {
    const lines = [b("Subscriptions", null, 1500), b("Subscriptions", "2026-12", 0)];
    expect(linesPlannedForMonth(lines, "2026-12")).toEqual([]);
    expect(linesPlannedForMonth(lines, "2026-11")).toEqual(["Subscriptions"]);
  });

  test("screen: the budget read is asked for the month being checked", async () => {
    const getBudgetedLines = vi.fn(async () => ["Subscriptions"]);
    render(<BillsSection dataLayer={billsLayer({ getBudgetedLines })} asOfDate="2026-12-10" />);
    await screen.findByTestId("audit-unbudgeted");
    expect(getBudgetedLines).toHaveBeenCalledWith(expect.anything(), "2026-12");
  });
});

describe("fixed-cost marks only stand in when the budget could not be read", () => {
  const series = () => detectRecurring(run("Netflix", months, 1500, "Subscriptions"), {});

  test("domain: a fixed line budgeted at $0 does not hide the charge when the budget loaded", () => {
    expect(auditAgainstBudget(series(), ["Subscriptions"], []).unbudgetedSeries).toHaveLength(1);
    expect(auditAgainstBudget(series(), ["Subscriptions"], ["Subscriptions"]).unbudgetedSeries).toHaveLength(0);
  });

  test("domain: when the budget read failed (null), the fixed marks still count", () => {
    expect(auditAgainstBudget(series(), ["Subscriptions"], null).unbudgetedSeries).toHaveLength(0);
  });

  test("screen: a fixed-marked Subscriptions line with no amount this month still lists Netflix", async () => {
    const settings = [{ planningCategory: "Subscriptions", recurring: true, recurringSource: "manual", pinned: false }];
    render(<BillsSection dataLayer={billsLayer({ getCategorySettings: async () => settings, getBudgetedLines: async () => [] })} asOfDate="2026-09-10" />);
    expect((await screen.findByTestId("audit-unbudgeted")).textContent).toContain("Netflix");
  });
});

describe("the year's top-bar figure names what it adds up", () => {
  test("the year view says spent so far plus budget for the rest of the year", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
    window.localStorage.setItem("equation-bar-view", "year");
    const YEAR = {
      kind: "year", year: "2027", mixedNote: null, monthsWithoutPay: [],
      bankCents: 10800000, maaserCents: 1080000, budgetCents: 6900000, leftOverCents: 2820000,
      spentSoFarCents: 240000, spentAgainstCents: 6700000, bigMonths: [],
    };
    const MONTH = {
      kind: "month", month: "2027-01", day: 13, daysInMonth: 31, noSalaryMonth: null,
      bankCents: 900000, maaserCents: 90000, budgetCents: 560000, leftOverCents: 250000,
      spentSoFarCents: 240000, spentAgainstCents: 550000, bigMonths: [],
    };
    render(<EquationBar equation={{ month: MONTH, year: YEAR, paySteps: { monthly: [], yearly: [], estimated: { monthly: false, yearly: false } } } as never} />);
    const text = screen.getByTestId("eq-budget").textContent!;
    expect(text).toContain("spent so far plus budget for the rest of the year");
    expect(text).not.toMatch(/^[^a-z]*budget for the year/);
  });
});
