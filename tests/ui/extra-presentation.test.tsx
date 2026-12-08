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
import { budgetLeftOver } from "../../src/domain/budget-month";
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
// The figures come from the real calculation (monthEquation), and the left-over figure is checked
// against the Budget screen's own function, so a change to the calculation cannot slip past this test.
const P = "plan-2026";
const budgetLine = (planningCategory: string, amountCents: number) => ({ planId: P, planningCategory, period: null, amountCents, source: "you" as const });
const equationInput = (retainedPot: boolean): EquationInput => ({
  prepared: [], accounts: [], changes: [], bigMonths: [],
  mapping: { Groceries: "Groceries", Rent: "Rent", Charity: "Charity", Paychecks: "Paychecks" },
  lines: [budgetLine("Groceries", 85000), budgetLine("Rent", 200000)],
  salary: { ...demoSalary(), ...(retainedPot ? {} : { maaserRate: 0, pot: null }), currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2026-11" } },
});
const shownCents = (id: string): number => {
  const figure = /\$([\d,]+)\.(\d{2})/.exec(screen.getByTestId(id).textContent ?? "");
  if (!figure) throw new Error(`No dollar figure in ${id}`);
  return Number(figure[1].replace(/,/g, "")) * 100 + Number(figure[2]);
};
test.each([false, true])("pot-off equation shows the real figures, and they add up; retained pot amount %s", (retainedPot) => {
  features.charityPot = false;
  const input = equationInput(retainedPot);
  const month = monthEquation(input, "2026-12", "2026-12-03");
  expect(month.maaserCents! > 0).toBe(retainedPot);
  render(<EquationBar equation={{ potName: "Giving", month, year: null, paySteps: { monthly: [], yearly: [], estimated: { monthly: false, yearly: false } } }} />);
  const maaser = retainedPot ? shownCents("eq-maaser") : 0;
  if (!retainedPot) expect(screen.queryByTestId("eq-maaser")).toBeNull();
  expect(shownCents("eq-bank")).toBe(month.bankCents);
  expect(shownCents("eq-left")).toBe(budgetLeftOver(input, "2026-12").leftOverCents);
  expect(shownCents("eq-bank") - maaser - shownCents("eq-budget")).toBe(shownCents("eq-left"));
  expect(screen.getAllByText("−")).toHaveLength(retainedPot ? 2 : 1);
  expect(screen.getByText("=")).toBeTruthy();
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
