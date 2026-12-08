// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { householdExtras, STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import HouseholdSettings from "../../src/ui/HouseholdSettings";
import EquationBar from "../../src/ui/shell/EquationBar";
import YearlyHeadsUp from "../../src/ui/dashboard/YearlyHeadsUp";
import RaiseDialog from "../../src/ui/yearly/RaiseDialog";
import AccountsSection from "../../src/ui/AccountsSection";
import { monthEquation, type EquationInput } from "../../src/domain/equation";
import { demoSalary } from "../demo";
let features = { ...ON };
let raisesUnavailable = false;
vi.mock("../../src/ui/lib/household-features-store", () => ({ useHouseholdFeatures: () => features, useHouseholdExtras: () => householdExtras(features, { hidden: [], order: {} }) }));
beforeEach(() => {
  features = { ...ON };
  raisesUnavailable = false;
  window.localStorage.clear();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/setup-progress")) return Response.json({ finishedAt: "2026-10-15T12:00:00.000Z", charity: "skipped" });
    if (url.endsWith("/household")) return Response.json({ youName: "Alex", partnerName: "Taylor" });
    if (url.endsWith("/include-partner")) return Response.json({ includePartner: false });
    if (url.endsWith("/heads-up")) return Response.json([
      { kind: "calendar-runs-out", label: "Calendar ends", calendarId: "toy", month: null, cents: null },
      { kind: "raise", label: "Holiday food", raiseId: 1, month: "2026-12", cents: 18000 },
      { kind: "bill-due", label: "Insurance", billId: 2, month: "2026-12", cents: 36000 },
    ]);
    if (url.endsWith("/raises")) return raisesUnavailable ? new Response(null, { status: 500 }) : Response.json([{ id: 1, when: { kind: "holiday" } }]);
    return Response.json([]);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
test("legacy finished reminders never offer Features and hidden setup steps disappear", async () => {
  features.charityPot = false; features.taxEstimate = false; features.holidays = false;
  render(<HouseholdSettings />);
  await waitFor(() => expect(screen.getAllByRole("link", { name: "Set this up" })).toHaveLength(5));
  expect(screen.queryByText("What do you want to use?")).toBeNull();
  expect(screen.queryByText("Charity")).toBeNull();
  expect(screen.queryByText("Your tax estimate")).toBeNull();
  expect(screen.queryByText("Holidays")).toBeNull();
});
// Invented figures, worked by hand (cents in brackets), not read back from the calculation:
//   Pay $120,000 a year; typed federal tax $18,000 and Social Security and Medicare $9,000; no benefits.
//   After tax $93,000 a year, so $7,750.00 a month lands in the bank [775,000].
//   A 5 percent pot takes 5% of $7,750.00 = $387.50 a month [38,750].
//   Budget lines: Groceries $850.00 + Rent $2,000.00 = $2,850.00 [285,000].
//   Pot kept: left over = 7,750.00 - 387.50 - 2,850.00 = $4,512.50 [451,250].
//   Pot gone: left over = 7,750.00 - 2,850.00 = $4,900.00 [490,000].
const P = "plan-2026";
const budgetLine = (planningCategory: string, amountCents: number) => ({ planId: P, planningCategory, period: null, amountCents, source: "you" as const });
const equationInput = (retainedPot: boolean): EquationInput => ({
  prepared: [], accounts: [], changes: [], bigMonths: [],
  mapping: { Groceries: "Groceries", Rent: "Rent", Charity: "Charity", Paychecks: "Paychecks" },
  lines: [budgetLine("Groceries", 85000), budgetLine("Rent", 200000)],
  salary: {
    ...demoSalary(), ...(retainedPot ? { maaserRate: 0.05 } : { maaserRate: 0, pot: null }),
    premiumMonthlyCents: 0, afterTaxBenefitsMonthlyCents: 0, benefits: [], paycheck: null,
    firmTaxes: { federalAnnualCents: 1_800_000, payrollAnnualCents: 900_000, otherAnnualCents: null },
    currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2026-11" },
  },
});
const shownCents = (id: string): number => {
  const figure = /\$([\d,]+)\.(\d{2})/.exec(screen.getByTestId(id).textContent ?? "");
  if (!figure) throw new Error(`No dollar figure in ${id}`);
  return Number(figure[1].replace(/,/g, "")) * 100 + Number(figure[2]);
};
const renderEquation = (retainedPot: boolean) => {
  const month = monthEquation(equationInput(retainedPot), "2026-12", "2026-12-03");
  render(<EquationBar equation={{ potName: "Giving", month, year: null, paySteps: { monthly: [], yearly: [], estimated: { monthly: false, yearly: false } } }} />);
  return month;
};
test.each([false, true])("pot-off equation shows hand-worked figures, and they add up; retained pot amount %s", (retainedPot) => {
  features.charityPot = false;
  const month = renderEquation(retainedPot);
  const expected = retainedPot ? { maaser: 38_750, left: 451_250 } : { maaser: 0, left: 490_000 };
  expect(month.maaserCents).toBe(expected.maaser);
  if (!retainedPot) expect(screen.queryByTestId("eq-maaser")).toBeNull();
  else expect(shownCents("eq-maaser")).toBe(expected.maaser);
  expect(shownCents("eq-bank")).toBe(775_000);
  expect(shownCents("eq-budget")).toBe(285_000);
  expect(shownCents("eq-left")).toBe(expected.left);
  expect(screen.getAllByText("−")).toHaveLength(retainedPot ? 2 : 1);
  expect(screen.getByText("=")).toBeTruthy();
});
test("the same pay leaves $387.50 less over with the pot kept than with it gone, and nothing else moves", () => {
  features.charityPot = false;
  renderEquation(false);
  const gone = { bank: shownCents("eq-bank"), budget: shownCents("eq-budget"), left: shownCents("eq-left") };
  cleanup();
  renderEquation(true);
  expect(shownCents("eq-bank")).toBe(gone.bank);
  expect(shownCents("eq-budget")).toBe(gone.budget);
  expect(gone.left - shownCents("eq-left")).toBe(38_750);
});
test.each([false, true])("holiday prompts disappear while ordinary bill prompts keep their amounts; raises unavailable %s", async (unavailable) => {
  raisesUnavailable = unavailable;
  features.holidays = false; render(<YearlyHeadsUp />);
  expect(await screen.findByText("Insurance")).toBeTruthy();
  expect(screen.getByText("$360.00")).toBeTruthy();
  expect(screen.queryByText("Calendar ends")).toBeNull();
  expect(screen.queryByText("Holiday food")).toBeNull();
});
test("editing a retained holiday raise offers restoration without converting it", async () => {
  features.holidays = false;
  const initial = { id: 1, label: "Holiday food", planningCategory: "Groceries", amountCents: 18000, when: { kind: "holiday" as const, calendarId: "toy", holidayKey: "toy-feast", countIn: "start" as const }, archivedAt: null };
  render(<RaiseDialog initial={initial} lines={["Groceries"]} onClose={() => {}} onSaved={() => {}} />);
  expect(screen.getByRole("link", { name: "Restore Holidays" }).getAttribute("href")).toBe("#/settings/layout");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(initial.when.kind).toBe("holiday");
});
test("partner-off ownership offers only you while keeping existing account rows and labels", async () => {
  features.partner = false; features.charityPot = false;
  const account = (id: string, owner: "me" | "partner" | "joint") => ({ id, name: id, owner, type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true });
  const owners = vi.fn();
  render(<AccountsSection dataLayer={{ loadDb: async () => ({} as any), getAccountsManage: async () => [account("Checking", "me"), account("Shared savings", "joint"), account("Taylor savings", "partner")], getAccountBalances: async () => [], getHousehold: async () => ({ youName: "Alex", partnerName: "Taylor" }), getIncludePartner: async () => false, getMaaserFloor: async () => 0, getCharityPot: async () => null, setAccountOwner: owners }} />);
  expect(await screen.findByText("Taylor savings")).toBeTruthy();
  expect(screen.getByText("Shared savings")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^Set .* owner to/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Set Checking owner to Alex", "Set Shared savings owner to Alex", "Set Taylor savings owner to Alex"]);
  expect(owners).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Set Shared savings owner to Alex" }));
  await waitFor(() => expect(owners).toHaveBeenCalledWith(expect.anything(), "Shared savings", "me"));
  fireEvent.click(screen.getByRole("button", { name: "Set Taylor savings owner to Alex" }));
  await waitFor(() => expect(owners).toHaveBeenCalledWith(expect.anything(), "Taylor savings", "me"));
});
