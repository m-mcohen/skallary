// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { configureHouseholdFeaturesStore, saveHouseholdFeatures, useHouseholdFeatures } from "../../src/ui/lib/household-features-store";
import { configurePageLayoutStore } from "../../src/ui/lib/page-layout-store";
import { savePageLayout } from "../../src/ui/lib/page-layout-store";
import { configureFirstStepsStore, useFirstSteps } from "../../src/ui/lib/first-steps-store";
import HouseholdFeaturesSettings from "../../src/ui/HouseholdFeaturesSettings";
import FeaturesStep from "../../src/ui/setup/FeaturesStep";
import MonthlyTakeHomeForm from "../../src/ui/setup/MonthlyTakeHomeForm";
import { HouseholdForm } from "../../src/ui/HouseholdSettings";
let features = { ...ON };
let pages = { hidden: [] as string[], order: {} };
let fail = false;
let gross = false;
let takeHomeCents: number | null = null;
let calls: { url: string; method: string; body: any }[];
beforeEach(() => {
  configureHouseholdFeaturesStore(); configurePageLayoutStore(); configureFirstStepsStore();
  features = { ...ON }; pages = { hidden: [], order: {} }; fail = false; gross = false; takeHomeCents = null; calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (method !== "GET" && fail) return Response.json({ error: "Could not save." }, { status: 500 });
    if (url.endsWith("household-features")) { if (body) features = body; return Response.json(features); }
    if (url.endsWith("page-layout")) { if (body) pages = body; return Response.json(pages); }
    if (url.endsWith("/first-steps")) return Response.json({ show: true, enabled: true, dismissed: false, doneCount: 1, steps: [{ id: "layout", done: true }, ...(!pages.hidden.includes("goals") ? [{ id: "goal", done: false }] : [])] });
    if (url.endsWith("/settings/household")) return Response.json({ youName: "Alex", partnerName: "Taylor" });
    if (url.endsWith("/include-partner")) return Response.json({ includePartner: false });
    if (url.endsWith("/charity-line")) return Response.json({ line: "Charity", stop: null });
    if (url.endsWith("/settings/salary")) return Response.json({ currentSalary: gross ? { kind: "gross", grossAnnualCents: 9000000, fromPeriod: "2026-10" } : takeHomeCents !== null ? { kind: "take-home", monthlyCents: takeHomeCents, fromPeriod: "2026-10" } : null });
    return new Response(null, { status: 204 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
test("feature store keeps another window's choice, refreshes on focus and rolls back failed saves", async () => {
  const { result } = renderHook(useHouseholdFeatures);
  await waitFor(() => expect(calls).toHaveLength(1));
  features.holidays = false;
  await act(async () => saveHouseholdFeatures((current) => ({ ...current, taxEstimate: false })));
  expect(result.current).toEqual({ ...ON, holidays: false, taxEstimate: false });
  fail = true;
  await expect(act(async () => saveHouseholdFeatures((current) => ({ ...current, partner: false })))).rejects.toThrow();
  expect(result.current.partner).toBe(true);
  features = { ...features, yearlyBills: false };
  act(() => window.dispatchEvent(new Event("focus")));
  await waitFor(() => expect(result.current.yearlyBills).toBe(false));
});
test("seven recovery switches use their original settings and report failed saves", async () => {
  features = { partner: false, charityPot: false, holidays: false, yearlyBills: false, taxEstimate: false };
  pages.hidden = ["goals", "whatif"];
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
  await waitFor(() => expect(screen.getAllByRole("switch").every((s) => s.getAttribute("aria-checked") === "false")).toBe(true));
  expect(screen.getAllByRole("switch")).toHaveLength(7);
  await user.click(screen.getByRole("switch", { name: "Goals and wish list" }));
  await waitFor(() => expect(pages.hidden).toEqual(["whatif"]));
  expect(calls.filter((c) => c.method === "PUT").map((c) => c.url)).toEqual(["/api/settings/page-layout"]);
  fail = true;
  await user.click(screen.getByRole("switch", { name: "Tax estimate" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("switch", { name: "Tax estimate" }).getAttribute("aria-checked")).toBe("false");
});
test("features confirmation has no Skip and a failed save blocks Next", async () => {
  const onDone = vi.fn(); const user = userEvent.setup(); render(<FeaturesStep onDone={onDone} onSkip={() => {}} />);
  expect(screen.getAllByRole("switch")).toHaveLength(7);
  expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
  fail = true; await user.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByRole("alert")).toBeTruthy(); expect(onDone).not.toHaveBeenCalled();
  fail = false; await user.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
});
test("monthly take-home shows the saved pay as grouped dollars and cents with no symbol", async () => {
  takeHomeCents = 123456; render(<MonthlyTakeHomeForm today="2026-12-03" />);
  await waitFor(() => expect(screen.getByLabelText("Monthly take-home pay")).toHaveValue("1,234.56"));
});
test("monthly take-home saves only current salary in the current local month", async () => {
  const user = userEvent.setup(); render(<MonthlyTakeHomeForm today="2026-12-03" />);
  const input = await screen.findByLabelText("Monthly take-home pay");
  await waitFor(() => expect(input).not.toBeDisabled());
  await user.type(input, "4,200.00"); await user.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("status");
  expect(calls.filter((c) => c.method === "POST")).toEqual([{ url: "/api/settings/income", method: "POST", body: { currentSalary: { kind: "take-home", monthlyCents: 420000, fromPeriod: "2026-12" } } }]);
});
test("monthly take-home keeps a saved start month, and a later one gets the note", async () => {
  takeHomeCents = 400000;
  const user = userEvent.setup(); render(<MonthlyTakeHomeForm today="2026-09-03" inSetup />);
  expect((await screen.findByTestId("salary-future-note")).textContent).toBe(
    "This salary is counted starting in October 2026. Starting a new job? Keep your current pay here and add the new job as a what-if.",
  );
  const input = screen.getByLabelText("Monthly take-home pay");
  await waitFor(() => expect(input).not.toBeDisabled());
  await user.clear(input); await user.type(input, "4,100.00"); await user.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("status");
  expect(calls.filter((c) => c.method === "POST")[0].body).toEqual({ currentSalary: { kind: "take-home", monthlyCents: 410000, fromPeriod: "2026-10" } });
});
test("saved gross pay is retained and restoration is offered without an income write", async () => {
  gross = true; render(<MonthlyTakeHomeForm today="2026-12-03" />);
  expect(await screen.findByRole("link", { name: "Settings, Pages and layout" })).toHaveAttribute("href", "#/settings/layout");
  expect(screen.queryByLabelText("Monthly take-home pay")).toBeNull();
  expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
});
test("saving one name preserves the hidden partner and inclusion choice", async () => {
  const user = userEvent.setup(); render(<HouseholdForm partnerEnabled={false} />);
  const name = await screen.findByLabelText("Account owner's name");
  await waitFor(() => expect(name).toHaveValue("Alex"));
  expect(screen.queryByLabelText("Partner's name")).toBeNull();
  await user.clear(name); await user.type(name, "Avery"); await user.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("status");
  expect(calls.filter((c) => c.method !== "GET")).toEqual([{ url: "/api/settings/household", method: "PUT", body: { youName: "Avery", partnerName: "Taylor" } }]);
});

test("a page visibility save immediately refreshes the first steps count", async () => {
  const { result } = renderHook(useFirstSteps);
  await waitFor(() => expect(result.current.steps).toHaveLength(2));
  await act(async () => savePageLayout((current) => ({ ...current, hidden: ["goals"] })));
  await waitFor(() => expect(result.current.steps).toHaveLength(1));
  expect(result.current.doneCount).toBe(1);
});

test("each switch has its one-line description, in Settings and in the setup step", async () => {
  const { EXTRA_DESCRIPTIONS, EXTRA_LABELS } = await import("../../src/domain/household-features");
  for (const view of [<HouseholdFeaturesSettings key="s" />, <FeaturesStep key="f" onDone={() => {}} onSkip={() => {}} />]) {
    render(view);
    for (const id of Object.keys(EXTRA_LABELS) as (keyof typeof EXTRA_LABELS)[]) {
      const toggle = screen.getByRole("switch", { name: EXTRA_LABELS[id] });
      expect(toggle).toHaveAccessibleDescription(EXTRA_DESCRIPTIONS[id]);
      expect(screen.getByText(EXTRA_DESCRIPTIONS[id])).toBeVisible();
    }
    cleanup();
  }
  expect(EXTRA_DESCRIPTIONS.taxEstimate).toBe("Work out taxes from your yearly salary. Off: you enter your take-home pay instead.");
});

test.each<[boolean, boolean, string[], string]>([
  [false, true, ["Account owner's name", "Partner's name"], "The first name is the person who set up Skallary, whoever is typing. Both names label the History."],
  [true, true, ["Your name", "Your partner's name"], "The first name is the person who set up Skallary, whoever is typing. Both names label the History."],
  [false, false, ["Account owner's name"], "This name is for the person who set up Skallary, whoever is typing. It labels the History."],
])("the names form (setup %s, partner %s) says whose name goes where, without autofill", async (setup, partnerEnabled, labels, words) => {
  render(<HouseholdForm setup={setup} partnerEnabled={partnerEnabled} />);
  for (const label of labels) {
    expect((await screen.findByLabelText(new RegExp(`^${label}`))).getAttribute("autocomplete")).toBe("off");
  }
  expect(screen.getByText(words)).toBeTruthy();
  if (partnerEnabled) expect(screen.getByText(setup ? "Leave this blank if it is just you." : "Leave this blank if there is no partner.")).toBeTruthy();
});
