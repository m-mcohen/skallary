// @vitest-environment jsdom
// tests/ui/GoalTemplates.test.tsx -- the Emergency fund, Down payment and Retirement templates in the goal
// dialog: suggestions that never replace a number the person typed, a budget or a rate that arrives
// late, a saved goal that opens as saved, and retirement accounts only. The dialog renders under
// React's Strict Mode, as the app does, so a state update that runs twice must give the same result.
// Values invented.
import { StrictMode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import GoalDialog from "../../src/ui/goals/GoalDialog";
import GoalAccountsDialog from "../../src/ui/goals/GoalAccountsDialog";
import GoalsSection, { type GoalsDataLayer } from "../../src/ui/GoalsSection";
import type { AccountFundingSummary, BudgetLine, Goal, GoalAccountLink } from "../../src/domain/plan-types";
import type { Account } from "../../src/domain/types";
import type { Db } from "../../src/ui/lib/db";

afterEach(cleanup);

const rates = { thirtyYear: { ratePct: 6.5, weekOf: "2026-12-03" }, fifteenYear: { ratePct: 5.75, weekOf: "2026-12-03" } };

function dialog(over: Partial<Parameters<typeof GoalDialog>[0]> = {}) {
  const onSave = vi.fn(async (_g: Goal) => {});
  const props = { open: true, onOpenChange: () => {}, editing: null, linkedCents: 0, onSave, getRates: async () => rates, ...over };
  const view = render(<GoalDialog {...props} />, { wrapper: StrictMode });
  return { ...view, onSave, props };
}
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const useTemplate = (label: string) => fireEvent.click(screen.getByRole("button", { name: `Use the ${label} template` }));

test("Emergency fund suggests six months of the every-month spending budget, and it can be changed", () => {
  dialog({ everyMonthBudgetCents: 300_000 });
  useTemplate("Emergency fund");
  expect(box("Target amount").value).toBe("18000.00");
  expect(screen.getByTestId("goal-emergency-note").textContent).toBe("Suggested: six months of your every-month spending budget ($3,000 a month). You can change it.");
  fireEvent.change(box("Target amount"), { target: { value: "12000" } });
  expect(box("Target amount").value).toBe("12000");
});

test("Emergency fund with no budget leaves the target blank and says why", () => {
  dialog({ everyMonthBudgetCents: null });
  useTemplate("Emergency fund");
  expect(box("Target amount").value).toBe("");
  expect(screen.getByTestId("goal-emergency-note").textContent).toBe("Set up your budget to get a suggested target: six months of your every-month spending.");
});

test("a target typed before choosing a template stays; a suggestion left alone goes when the template changes", () => {
  dialog({ everyMonthBudgetCents: 300_000 });
  fireEvent.change(box("Target amount"), { target: { value: "5000" } });
  useTemplate("Emergency fund");
  expect(box("Target amount").value).toBe("5000");
  cleanup();
  dialog({ everyMonthBudgetCents: 300_000 });
  useTemplate("Emergency fund");
  expect(box("Target amount").value).toBe("18000.00");
  useTemplate("Vacation");
  expect(box("Target amount").value).toBe("");
});

test("a budget that finishes loading after the person typed a target never replaces it", () => {
  const { rerender, props } = dialog({ everyMonthBudgetCents: undefined });
  useTemplate("Emergency fund");
  expect(box("Target amount").value).toBe("");
  fireEvent.change(box("Target amount"), { target: { value: "7500" } });
  rerender(<GoalDialog {...props} everyMonthBudgetCents={300_000} />);
  expect(box("Target amount").value).toBe("7500");
});

test("a budget that finishes loading while the target is untouched fills it in", () => {
  const { rerender, props } = dialog({ everyMonthBudgetCents: undefined });
  useTemplate("Emergency fund");
  rerender(<GoalDialog {...props} everyMonthBudgetCents={250_000} />);
  expect(box("Target amount").value).toBe("15000.00");
});

test("a saved goal opens with its own target, never recalculated", () => {
  const saved: Goal = {
    id: "g1", name: "Rainy day", goalType: "emergency_fund", targetAmountCents: 100_000, targetDate: null, priority: 0,
    currentAmountCents: 0, plannedMonthlyCents: 0, notes: "", archivedAt: null,
  };
  dialog({ editing: saved, everyMonthBudgetCents: 300_000 });
  expect(box("Target amount").value).toBe("1000.00");
});

test("Down payment asks the home price and suggests 20% of it; a typed target stays", () => {
  dialog();
  useTemplate("Down payment");
  fireEvent.change(box("Home price"), { target: { value: "400000" } });
  expect(box("Target amount").value).toBe("80000.00");
  fireEvent.change(box("Home price"), { target: { value: "450000" } });
  expect(box("Target amount").value).toBe("90000.00");
  fireEvent.change(box("Target amount"), { target: { value: "70000" } });
  fireEvent.change(box("Home price"), { target: { value: "500000" } });
  expect(box("Target amount").value).toBe("70000");
});

test("Down payment feeds the price and target into Work out the payment; only Use this sets the ongoing cost, and saving adds no budget line", async () => {
  const { onSave } = dialog();
  useTemplate("Down payment");
  fireEvent.change(box("Home price"), { target: { value: "400000" } });
  fireEvent.click(screen.getByRole("button", { name: "Work out the payment" }));
  expect(box("Price").value).toBe("400000.00");
  expect(box("Down payment").value).toBe("80000.00");
  await waitFor(() => expect(box("Rate (%)").value).toBe("6.5"));
  fireEvent.change(box("Property tax a year"), { target: { value: "6000" } });
  fireEvent.change(box("Insurance a year"), { target: { value: "1200" } });
  expect(box("Ongoing cost a month (optional)").value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Use this" }));
  // $320,000 at 6.5% over 30 years is $2,022.62 a month, plus $500.00 tax and $100.00 insurance.
  expect(box("Ongoing cost a month (optional)").value).toBe("2622.62");
  fireEvent.click(screen.getByText("Save goal"));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(onSave.mock.calls[0][0]).toMatchObject({ goalType: "home_down_payment", targetAmountCents: 8_000_000, ongoingMonthlyCents: 262_262, ongoingStartedPeriod: null, ongoingBudgetLine: null });
});

test("the Goals screen reads the every-month budget, with its changes, for the Emergency fund", async () => {
  const lines: BudgetLine[] = [
    { planId: "p1", planningCategory: "Rent", period: null, amountCents: 200_000 },
    { planId: "p1", planningCategory: "Groceries", period: null, amountCents: 50_000 },
    { planId: "p1", planningCategory: "Paychecks", period: null, amountCents: 600_000 },
    { planId: "p1", planningCategory: "Groceries", period: "2026-12", amountCents: 90_000 },
  ];
  const dataLayer: Partial<GoalsDataLayer> = {
    loadDb: async () => ({}) as Db, listGoals: async () => [], upsertGoal: vi.fn(async () => {}), listWishlistItems: async () => [],
    getAccounts: async () => [], getAccountBalances: async () => [], getTransactions: async () => [], listGoalAccountLinks: async () => [],
    getBudgetLines: async () => lines, getMortgageRates: async () => rates,
    // Rent changed to 2,500.00 long ago, with no end: the usual month is 2,500.00 + 500.00.
    getBudgetExtras: async () => ({ changes: [{ id: 1, planId: "p1", planningCategory: "Rent", fromMonth: "2000-01", amountCents: 250_000, reason: "changed", goalId: null, createdAt: "" }] }),
  };
  render(<GoalsSection dataLayer={dataLayer} planId="p1" defaultDialogOpen />);
  fireEvent.click(await screen.findByRole("button", { name: "Use the Emergency fund template" }));
  await waitFor(() => expect(box("Target amount").value).toBe("18000.00"));
});

test("reopening a saved goal never fills in or clears its target, even when the budget changed between openings", async () => {
  const saved: Goal = {
    id: "g1", name: "Rainy day", goalType: "emergency_fund", targetAmountCents: 1_800_000, targetDate: null, priority: 0,
    currentAmountCents: 0, plannedMonthlyCents: 0, notes: "", archivedAt: null,
  };
  const rent = (amountCents: number): BudgetLine[] => [{ planId: "p1", planningCategory: "Rent", period: null, amountCents }];
  // The first opening reads 3,000.00 a month; the second waits, then reads 4,000.00.
  let release: (lines: BudgetLine[]) => void = () => {};
  const later = new Promise<BudgetLine[]>((resolve) => (release = resolve));
  let reads = 0;
  const upsertGoal = vi.fn(async (_db: Db, _g: Goal) => {});
  const dataLayer: Partial<GoalsDataLayer> = {
    loadDb: async () => ({}) as Db, listGoals: async () => [saved], upsertGoal, listWishlistItems: async () => [],
    getAccounts: async () => [], getAccountBalances: async () => [], getTransactions: async () => [], listGoalAccountLinks: async () => [],
    getMortgageRates: async () => rates, getBudgetExtras: async () => ({ changes: [] }),
    getBudgetLines: async () => (++reads === 1 ? rent(300_000) : later),
  };
  render(<GoalsSection dataLayer={dataLayer} planId="p1" />, { wrapper: StrictMode });
  fireEvent.click(await screen.findByRole("button", { name: "Edit Rainy day" }));
  await waitFor(() => expect(screen.getByTestId("goal-emergency-note").textContent).toContain("$3,000 a month"));
  expect(box("Target amount").value).toBe("18000.00");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(await screen.findByRole("button", { name: "Edit Rainy day" }));
  await waitFor(() => expect(box("Name").value).toBe("Rainy day"));
  expect(box("Target amount").value).toBe("18000.00"); // while the budget reloads
  release(rent(400_000));
  await waitFor(() => expect(screen.getByTestId("goal-emergency-note").textContent).toContain("$4,000 a month"));
  expect(box("Target amount").value).toBe("18000.00");
  fireEvent.change(box("Name"), { target: { value: "Rainy days" } });
  fireEvent.click(screen.getByText("Save goal"));
  await waitFor(() => expect(upsertGoal).toHaveBeenCalledTimes(1));
  expect(upsertGoal.mock.calls[0][1]).toMatchObject({ name: "Rainy days", targetAmountCents: 1_800_000 });
});

test("a suggestion that did not fill the target is never taken for one: a saved target survives switching templates", () => {
  const saved: Goal = {
    id: "g2", name: "Cushion", goalType: "savings", targetAmountCents: 1_800_000, targetDate: null, priority: 0,
    currentAmountCents: 0, plannedMonthlyCents: 0, notes: "", archivedAt: null,
  };
  dialog({ editing: saved, everyMonthBudgetCents: 300_000 });
  useTemplate("Emergency fund"); // suggests 18,000.00, the same number as the saved target
  expect(box("Target amount").value).toBe("18000.00");
  useTemplate("Vacation");
  expect(box("Target amount").value).toBe("18000.00");
  cleanup();
  // A new goal: an unedited suggestion still goes when the template changes.
  dialog({ everyMonthBudgetCents: 300_000 });
  useTemplate("Emergency fund");
  expect(box("Target amount").value).toBe("18000.00");
  useTemplate("Vacation");
  expect(box("Target amount").value).toBe("");
});

test("a budget that cannot be read says so and offers Try again, not Set up your budget", async () => {
  const lines: BudgetLine[] = [{ planId: "p1", planningCategory: "Rent", period: null, amountCents: 200_000 }];
  let extrasReads = 0;
  const dataLayer: Partial<GoalsDataLayer> = {
    loadDb: async () => ({}) as Db, listGoals: async () => [], upsertGoal: vi.fn(async () => {}), listWishlistItems: async () => [],
    getAccounts: async () => [], getAccountBalances: async () => [], getTransactions: async () => [], listGoalAccountLinks: async () => [],
    getBudgetLines: async () => lines, getMortgageRates: async () => rates,
    getBudgetExtras: async () => {
      if (++extrasReads === 1) throw new Error("offline");
      return { changes: [] };
    },
  };
  render(<GoalsSection dataLayer={dataLayer} planId="p1" defaultDialogOpen />, { wrapper: StrictMode });
  fireEvent.click(await screen.findByRole("button", { name: "Use the Emergency fund template" }));
  const alert = await screen.findByTestId("goal-budget-error");
  expect(alert.textContent).toContain("Could not read your budget");
  expect(screen.queryByText(/Set up your budget/)).toBeNull();
  expect(box("Target amount").value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(box("Target amount").value).toBe("12000.00"));
  expect(screen.queryByTestId("goal-budget-error")).toBeNull();
});

const acct = (id: string, name: string, type: string): Account => ({ id, name, type, institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" });
const summary = (account: Account): AccountFundingSummary => ({ account, balanceCents: 1_000_000, allocatedCents: 0, availableCents: 1_000_000, overAllocated: false, entireGoalId: null });
const RETIRE: Goal = {
  id: "r1", name: "Retirement", goalType: "retirement", targetAmountCents: 50_000_000, targetDate: null, priority: 0,
  currentAmountCents: 0, plannedMonthlyCents: 0, notes: "", archivedAt: null,
};
const SUMMARIES = [summary(acct("chk", "Checking", "checking")), summary(acct("ira", "Invented IRA", "ira")), summary(acct("brk", "Brokerage", "brokerage"))];

test("a Retirement goal offers retirement accounts only", () => {
  render(<GoalAccountsDialog open onOpenChange={() => {}} goal={RETIRE} summaries={SUMMARIES} links={[]} goalNames={{ r1: "Retirement" }} onSave={vi.fn(async () => {})} />);
  expect(screen.getByText("Invented IRA")).toBeTruthy();
  expect(screen.queryByText("Checking")).toBeNull();
  expect(screen.queryByText("Brokerage")).toBeNull();
  expect(screen.getByText("A retirement goal offers retirement accounts only.")).toBeTruthy();
});

test("an older Retirement goal keeps its link to another account: it is listed, and saving keeps it", async () => {
  const links: GoalAccountLink[] = [{ goalId: "r1", accountId: "brk", mode: "fixed", amountCents: 200_000 }];
  const onSave = vi.fn(async () => {});
  render(<GoalAccountsDialog open onOpenChange={() => {}} goal={RETIRE} summaries={SUMMARIES} links={links} goalNames={{ r1: "Retirement" }} onSave={onSave} />);
  expect(screen.getByText("Brokerage")).toBeTruthy();
  expect(screen.queryByText("Checking")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save accounts" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("r1", links));
});

test("other templates offer every account", () => {
  render(<GoalAccountsDialog open onOpenChange={() => {}} goal={{ ...RETIRE, goalType: "vacation", name: "Trip" }} summaries={SUMMARIES} links={[]} goalNames={{}} onSave={vi.fn(async () => {})} />);
  for (const name of ["Checking", "Invented IRA", "Brokerage"]) expect(screen.getByText(name)).toBeTruthy();
});

// The walk-through: a Retirement goal offered Work out the payment, a loan payment helper with nothing to pay off.
test("a Retirement goal does not offer Work out the payment; other goals still do", () => {
  dialog();
  expect(screen.getByRole("button", { name: "Work out the payment" })).toBeTruthy();
  useTemplate("Retirement");
  expect(screen.queryByRole("button", { name: "Work out the payment" })).toBeNull();
  useTemplate("Vacation");
  expect(screen.getByRole("button", { name: "Work out the payment" })).toBeTruthy();
  cleanup();
  dialog({ editing: RETIRE });
  expect(screen.queryByRole("button", { name: "Work out the payment" })).toBeNull();
});
