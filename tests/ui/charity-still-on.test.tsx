// @vitest-environment jsdom
// tests/ui/charity-still-on.test.tsx -- hiding the Charity pot extra while the pot still takes money
// from pay says how much a month and offers to stop the pot itself. Values invented.
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { settingsMoneyIn } from "../../src/domain/budget-income";
import { formatCents } from "../../src/domain/money";
import { charityLineStop, charityStillPlanned, stoppedYear, type CharityBudget } from "../../src/domain/charity-line";
import { formatPeriodLabel, localDateIso } from "../../src/domain/period";
import type { SalaryAssumptions } from "../../src/domain/salary";
import { configureHouseholdFeaturesStore } from "../../src/ui/lib/household-features-store";
import { configurePageLayoutStore } from "../../src/ui/lib/page-layout-store";
import HouseholdFeaturesSettings from "../../src/ui/HouseholdFeaturesSettings";
import { demoSalary } from "../demo";

const stored = { on: true, name: "Giving", kind: "percent", fixedCents: null, fixedFrom: null, counts: { me: true, partner: false, joint: true }, rateBps: 600 };
let pot: typeof stored;
let features = { ...ON };
let puts: { url: string; body: any }[];
let noSalary = false;
// The Charity budget line, every month, in this year's budget, and what a goal adds to it.
let charityLine = 0;
let goalAdds = 0;
const thisMonth = localDateIso().slice(0, 7);
const plan = { id: "p1", name: "This year", startDate: `${thisMonth.slice(0, 4)}-01-01`, endDate: `${thisMonth.slice(0, 4)}-12-31`, createdAt: "" };
const salary = (): SalaryAssumptions => ({
  ...demoSalary(),
  currentSalary: noSalary ? null : { kind: "gross", grossAnnualCents: 7_300_000, fromPeriod: "2026-01" },
  additionalSalary: null,
  pot: { ...pot, floorCents: 0 } as SalaryAssumptions["pot"],
});
beforeEach(() => {
  configureHouseholdFeaturesStore(); configurePageLayoutStore();
  pot = { ...stored, counts: { ...stored.counts } }; features = { ...ON }; puts = []; noSalary = false; charityLine = 0; goalAdds = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method !== "GET") puts.push({ url, body });
    if (url.endsWith("household-features")) { if (body) features = body; return Response.json(features); }
    if (url.endsWith("page-layout")) return Response.json({ hidden: [], order: {} });
    if (url.endsWith("/settings/salary")) return Response.json(salary());
    if (url.endsWith("/settings/charity-pot")) { if (body) pot = { ...pot, ...body }; return Response.json(pot); }
    if (url === "/api/plans") return Response.json([plan]);
    // The server's answers, worked out with the same domain code it uses.
    const budgets = (): CharityBudget[] => [{ plan, lines: [{ planId: "p1", planningCategory: "Charity", period: null, amountCents: charityLine }, { planId: "p1", planningCategory: "Groceries", period: null, amountCents: 61_000 }],
      changes: goalAdds ? [{ id: 1, planId: "p1", planningCategory: "Charity", fromMonth: thisMonth, amountCents: goalAdds, reason: "goal", goalId: "g", createdAt: "" }] : [], bigMonths: [] }];
    if (url === "/api/charity-line") return Response.json({ line: "Charity", stop: charityLineStop(budgets(), thisMonth) });
    if (url === "/api/charity-line/stop") {
      const stopped = charityLineStop(budgets(), thisMonth)!;
      const after = budgets().map((b) => stoppedYear(b, stopped.years[0]));
      charityLine = 0;
      return Response.json({ stopped, still: charityStillPlanned(after, thisMonth) });
    }
    return new Response(null, { status: 204 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("hiding the pot says what it still puts aside, and only the button stops it", async () => {
  const month = settingsMoneyIn(salary(), localDateIso().slice(0, 7)).maaserCents;
  expect(month).toBeGreaterThan(0);
  const onChanged = vi.fn();
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings onChanged={onChanged} />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  expect(await screen.findByText(`The Set-aside pot is hidden, but Giving still puts ${formatCents(month)} a month aside from your pay, and your figures still count it.`)).toBeVisible();
  expect(puts.map((p) => p.url)).toEqual(["/api/settings/household-features"]);
  expect(pot.on).toBe(true);
  await user.click(screen.getByRole("button", { name: "Also stop putting money aside" }));
  expect(await screen.findByText("Giving now puts nothing aside. Its settings are kept for when you turn it back on.")).toBeVisible();
  expect(puts.at(-1)).toEqual({ url: "/api/settings/charity-pot", body: { on: false, name: "Giving", kind: "percent", fixedCents: null, fixedFrom: null, counts: { me: true, partner: false, joint: true } } });
  expect(pot.rateBps).toBe(600);
  expect(onChanged).toHaveBeenCalledOnce();
});

test("no message when the pot is already off", async () => {
  pot.on = false;
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  await waitFor(() => expect(features.charityPot).toBe(false));
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByRole("button", { name: "Also stop putting money aside" })).toBeNull();
});

test("a set amount with no salary saved still gets the message and the button", async () => {
  noSalary = true;
  pot = { ...pot, kind: "monthly", fixedCents: 9_100, rateBps: null } as typeof stored;
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  expect(await screen.findByText(`The Set-aside pot is hidden, but Giving still puts ${formatCents(9_100)} a month aside, and your figures still count it.`)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Also stop putting money aside" }));
  expect(await screen.findByText("Giving now puts nothing aside. Its settings are kept for when you turn it back on.")).toBeVisible();
  expect(puts.at(-1)!.body).toMatchObject({ on: false, kind: "monthly", fixedCents: 9_100 });
});

test("turning the Charity pot back on while the pot is stopped says so, links to Salary, and starts nothing", async () => {
  features = { ...ON, charityPot: false };
  pot.on = false;
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  const note = await screen.findByText(/Giving is stopped, so nothing is put aside\. To start it again, go to/);
  expect(note).toHaveTextContent("Giving is stopped, so nothing is put aside. To start it again, go to Settings, Salary.");
  expect(screen.getByRole("link", { name: "Settings, Salary" })).toHaveAttribute("href", "#/settings/salary");
  expect(puts.map((p) => p.url)).toEqual(["/api/settings/household-features"]);
  expect(pot.on).toBe(false);
});

test("stopping the pot while the Charity line still plans money offers a second button; each press changes only its own part", async () => {
  charityLine = 25_000;
  const onChanged = vi.fn();
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings onChanged={onChanged} />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  // Before any press: no offer for the line, and nothing but the switch saved.
  await screen.findByRole("button", { name: "Also stop putting money aside" });
  expect(screen.queryByRole("button", { name: /Also stop planning/ })).toBeNull();
  // The first press stops the pot and nothing else.
  await user.click(screen.getByRole("button", { name: "Also stop putting money aside" }));
  expect(await screen.findByText("Your Charity budget line still plans $250.00 a month, and your figures still count it.")).toBeVisible();
  expect(puts.map((p) => p.url)).toEqual(["/api/settings/household-features", "/api/settings/charity-pot"]);
  expect(onChanged).toHaveBeenCalledOnce();
  // The second press sets the line to $0 from this month on, and touches the pot no further.
  await user.click(screen.getByRole("button", { name: "Also stop planning $250.00 a month for Charity" }));
  expect(await screen.findByText(`Your Charity budget line now plans nothing from ${formatPeriodLabel(thisMonth)} on. Earlier months keep their budget.`)).toBeVisible();
  // One request: the server stops the line in every open year at once, for the amount shown.
  expect(puts.slice(2)).toEqual([{ url: "/api/charity-line/stop", body: { cents: 25_000, token: expect.any(String) } }]);
  expect(onChanged).toHaveBeenCalledTimes(2);
});

test("when a goal still adds to Charity, the button offers only the line's own amount and the result says what the goal still adds", async () => {
  charityLine = 25_000; goalAdds = 4_000;
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  await user.click(await screen.findByRole("button", { name: "Also stop putting money aside" }));
  await user.click(await screen.findByRole("button", { name: "Also stop planning $250.00 a month for Charity" }));
  expect(await screen.findByText(`Your Charity budget line now plans nothing of its own from ${formatPeriodLabel(thisMonth)} on. Goals still add $40.00 a month to Charity, and your figures count that. Earlier months keep their budget.`)).toBeVisible();
  expect(puts.at(-1)).toEqual({ url: "/api/charity-line/stop", body: { cents: 25_000, token: expect.any(String) } });
});

test("a refused stop shows the server's words and changes nothing on screen", async () => {
  charityLine = 25_000;
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => url === "/api/charity-line/stop"
    ? Response.json({ ok: false, error: "Your Charity line changed since this was shown, so nothing was changed. Look at it again, then try once more." }, { status: 400 })
    : real(url, init)));
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  await user.click(await screen.findByRole("button", { name: "Also stop putting money aside" }));
  await user.click(await screen.findByRole("button", { name: "Also stop planning $250.00 a month for Charity" }));
  expect(await screen.findByText("Your Charity line changed since this was shown, so nothing was changed. Look at it again, then try once more.")).toBeVisible();
  expect(screen.queryByText(/now plans nothing/)).toBeNull();
});

test("no second button when the Charity line plans nothing once the pot is stopped", async () => {
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  await user.click(await screen.findByRole("button", { name: "Also stop putting money aside" }));
  await screen.findByText("Giving now puts nothing aside. Its settings are kept for when you turn it back on.");
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByRole("button", { name: /Also stop planning/ })).toBeNull();
  expect(puts.map((p) => p.url)).toEqual(["/api/settings/household-features", "/api/settings/charity-pot"]);
});

test("with the Charity pot already off, opening the screen says what the pot still puts aside, from the saved data", async () => {
  features = { ...ON, charityPot: false };
  const month = settingsMoneyIn(salary(), thisMonth).maaserCents;
  render(<HouseholdFeaturesSettings />);
  expect(await screen.findByText(`The Set-aside pot is hidden, but Giving still puts ${formatCents(month)} a month aside from your pay, and your figures still count it.`)).toBeVisible();
  expect(screen.getByRole("button", { name: "Also stop putting money aside" })).toBeVisible();
  expect(puts).toEqual([]);
});

test("with the pot stopped and the Charity line still planning money, the line's offer is there on every visit and after switching again", async () => {
  features = { ...ON, charityPot: false };
  pot.on = false; charityLine = 25_000;
  const first = render(<HouseholdFeaturesSettings />);
  expect(await screen.findByText("Your Charity budget line still plans $250.00 a month, and your figures still count it.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Also stop putting money aside" })).toBeNull();
  // Leaving and coming back: the same offer, read again from what is saved.
  first.unmount();
  const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
  await screen.findByRole("button", { name: "Also stop planning $250.00 a month for Charity" });
  // Switching the extra on hides it; switching it off again shows it again.
  await user.click(screen.getByRole("switch", { name: "Set-aside pot" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /Also stop planning/ })).toBeNull());
  await user.click(screen.getByRole("switch", { name: "Set-aside pot" }));
  await screen.findByRole("button", { name: "Also stop planning $250.00 a month for Charity" });
  expect(puts.map((p) => p.url)).toEqual(["/api/settings/household-features", "/api/settings/household-features"]);
});

test("after the pot is stopped here, coming back shows the line's offer, not the pot's", async () => {
  charityLine = 25_000;
  const user = userEvent.setup(); const first = render(<HouseholdFeaturesSettings />);
  await user.click(await screen.findByRole("switch", { name: "Set-aside pot" }));
  await user.click(await screen.findByRole("button", { name: "Also stop putting money aside" }));
  await screen.findByRole("button", { name: "Also stop planning $250.00 a month for Charity" });
  first.unmount();
  render(<HouseholdFeaturesSettings />);
  await screen.findByRole("button", { name: "Also stop planning $250.00 a month for Charity" });
  expect(screen.queryByRole("button", { name: "Also stop putting money aside" })).toBeNull();
});

test("with the extra off and nothing still taken or planned, nothing extra is shown", async () => {
  features = { ...ON, charityPot: false };
  pot.on = false;
  render(<HouseholdFeaturesSettings />);
  await screen.findByRole("switch", { name: "Set-aside pot" });
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByRole("status")).toBeNull();
});

const READ_FAILED = "Could not read your Charity pot or your Charity budget line, so nothing is offered here. Nothing was changed.";
// Either read failing: say so, offer nothing, and Try again reads both again.
for (const failing of ["/api/settings/salary", "/api/charity-line"]) {
  test(`when ${failing === "/api/charity-line" ? "the Charity line" : "the pot's settings"} cannot be read, the screen says so with Try again and offers nothing`, async () => {
    features = { ...ON, charityPot: false };
    pot.on = false; charityLine = 25_000;
    let down = true;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => down && url === failing
      ? Response.json({ ok: false, error: "Invented read failure" }, { status: 500 })
      : real(url, init)));
    const user = userEvent.setup(); render(<HouseholdFeaturesSettings />);
    expect(await screen.findByText(READ_FAILED)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Also stop/ })).toBeNull();
    down = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Also stop planning $250.00 a month for Charity" });
    expect(screen.queryByText(READ_FAILED)).toBeNull();
    expect(puts).toEqual([]);
  });
}

test("with no Charity line at all, nothing extra is shown and no read failure is claimed", async () => {
  features = { ...ON, charityPot: false };
  pot.on = false;
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => url === "/api/charity-line"
    ? Response.json({ ok: false, error: "There is no Charity line in this year's budget or a later one, so there is nothing to stop." }, { status: 400 })
    : real(url, init)));
  render(<HouseholdFeaturesSettings />);
  await screen.findByRole("switch", { name: "Set-aside pot" });
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText(READ_FAILED)).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});
