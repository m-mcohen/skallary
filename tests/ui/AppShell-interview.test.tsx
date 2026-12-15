// @vitest-environment jsdom
// tests/ui/AppShell-interview.test.tsx -- the first-run gate (design 5.3, items 17 and 41). With
// no household the interview is all there is; its only required step is the names; every other
// step skips; the end makes this year's budget and opens the app on Set up budget. A household
// whose interview is finished (the owner's, the sample's) never sees it.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { standardPack } from "../../src/domain/starter-pack";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { configureHouseholdFeaturesStore } from "../../src/ui/lib/household-features-store";
import { configurePageLayoutStore } from "../../src/ui/lib/page-layout-store";
import AppShell from "../../src/ui/shell/AppShell";
import { SETUP_REGISTRY } from "../../src/ui/setup/steps";
import { FIRST_STEPS_WAIT_MS } from "../../src/ui/setup/SetupInterview";
import { SETUP_STEPS } from "../../src/domain/setup-progress";
import { demoHousehold } from "../demo";
import { version } from "../../package.json";
import { startHeartbeat } from "../../src/ui/lib/heartbeat";

// The steps' own screens read their settings through many routes; stand-ins keep this test on the flow.
vi.mock("../../src/ui/CurrentSalaryCard", () => ({ default: () => null }));
vi.mock("../../src/ui/CharityPotSettings", () => ({ default: () => null }));
vi.mock("../../src/ui/ConnectorSection", () => ({ default: () => null }));
vi.mock("../../src/ui/AccountsSection", () => ({ default: () => null }));
vi.mock("../../src/ui/yearly/YearlyCostsTab", () => ({ default: () => <p>Saved yearly bills</p> }));
vi.mock("../../src/ui/WishlistSection", () => ({ default: () => <p>Saved wishes</p> }));

let household: unknown;
let progress: Record<string, string>;
let calls: { method: string; url: string; body: unknown }[];
let beginStatus = 204;
let featureChoices = { ...ON };
let hiddenPages: string[] = [];

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

beforeEach(() => {
  window.location.hash = "";
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  configureHouseholdFeaturesStore(); configurePageLayoutStore();
  household = null;
  progress = {};
  calls = [];
  beginStatus = 204;
  featureChoices = { ...ON };
  hiddenPages = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    if (url === "/api/settings/household-features") return json(featureChoices);
    if (url === "/api/settings/page-layout") return json({ hidden: hiddenPages, order: {} });
    if (url === "/api/settings/household") {
      if (method === "PUT") household = body;
      return json(household);
    }
    if (url === "/api/settings/include-partner") return method === "POST" ? new Response(null, { status: 204 }) : json({ includePartner: true });
    if (url === "/api/settings/setup-progress") return json(progress);
    const step = url.match(/^\/api\/settings\/setup-progress\/(\w+)$/);
    if (step) {
      progress = { ...progress, [step[1]]: (body as { state: string }).state };
      return json(progress);
    }
    if (url === "/api/holiday-calendars") return json([{ id: "us-national", name: "US national holidays", source: "us-national", on: false, importedAt: null, coversThrough: null }]);
    if (url === "/api/settings/tax") return json({ filingStatus: null, children: null });
    if (url === "/api/first-steps/begin") return beginStatus === 204 ? new Response(null, { status: 204 }) : json({ error: "down" }, beginStatus);
    if (url === "/api/packs/standard-us-household?forSetup=1") return json(standardPack());
    if (url === "/api/packs") return json({ error: "not in this test" }, 500);
    if (url === "/api/packs/standard-us-household/apply") return json({ categoriesAdded: 3, rulesAdded: 0, groups: "standard", note: null });
    if (url === "/api/setup/finish") {
      progress = { ...progress, finishedAt: "2026-03-10T12:00:00.000Z" };
      return json({ planId: "plan-2026", created: true });
    }
    return json({ error: "not in this test" }, 500);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.location.hash = "";
});

test("the registry holds every step, holidays included, in interview order, and feature confirmation and Household are required", () => {
  expect(SETUP_REGISTRY.map((s) => s.id)).toEqual([...SETUP_STEPS]);
  expect(SETUP_REGISTRY.filter((s) => s.required).map((s) => s.id)).toEqual(["features", "household"]);
});

test("with no household the interview is all there is; after the last step the app opens on Set up budget", async () => {
  const user = userEvent.setup();
  render(<AppShell />);
  await screen.findByRole("heading", { name: "What do you want to use?" });
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.type(await screen.findByLabelText(/your name/i), demoHousehold().youName);
  expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
  // Row 142 (kept): what is required, and that any step can wait.
  expect(screen.getByText("Confirm your features and save your name to begin. You can come back to any step later.")).toBeTruthy();
  // The household step is required: no skip.
  expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
  await user.click(screen.getByRole("button", { name: /next/i }));

  // Task 3.5, rows 144-149: each step's opening line, as the owner trimmed it.
  const INTRO: Record<string, string> = {
    "How you are paid": "Type the salary you are paid now and how often you are paid, then save. Pay stub figures make take-home pay exact.",
    "Your tax estimate": "The app estimates federal income tax, Social Security and Medicare from these. State tax is not estimated.",
    "Set-aside pot": "Set aside money for one purpose, such as charity or a health savings account (HSA). If you do, switch on the kind you have and fill it in. If not, press Next.",
    Holidays: "Some yearly costs follow a holiday. To plan for those, switch on a holiday calendar. If not, press Next.",
    "Your accounts": "Say whose each account is and what kind it is.",
    "How to start filing": "How should the app start sorting your spending? Pick a starting set, then how much of it to use. You can change this later in Settings, Mappings.",
  };
  for (const title of ["How you are paid", "Your tax estimate", "Set-aside pot", "Holidays", "Link your banks", "Your accounts", "How to start filing"]) {
    await screen.findByRole("heading", { name: title });
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
    if (INTRO[title]) expect(screen.getByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").replace(/\s+/g, " ").trim().startsWith(INTRO[title]))).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Skip for now" }));
  }
  // Row 143: the finish step names what was skipped and where it is listed, and stops there.
  const skippedLine = await screen.findByText(/^You skipped: /);
  expect(skippedLine.textContent).toMatch(/Settings, Household lists them\.$/);
  expect(skippedLine.textContent).not.toMatch(/any screen that needs one says so/);
  await user.click(await screen.findByRole("button", { name: /make this year's budget/i }));

  expect(await screen.findByRole("link", { name: "Dashboard" })).toBeTruthy();
  expect(window.location.hash).toBe("#/budget/month?setup=1");
  expect(household).toEqual({ youName: demoHousehold().youName, partnerName: null });
  expect(progress).toMatchObject({ household: "done", pay: "skipped", tax: "skipped", charity: "skipped", holidays: "skipped", banks: "skipped", accounts: "skipped", filing: "skipped" });
  // Skipping the filing step is choice b: the standard categories are still added.
  expect(calls.find((c) => c.url === "/api/packs/standard-us-household/apply")?.body).toEqual({ choice: "categories-only" });
  expect(calls.filter((c) => c.url === "/api/setup/finish")).toHaveLength(1);
});

test("a household whose interview is finished opens straight into the app", async () => {
  household = demoHousehold();
  progress = { ...Object.fromEntries(SETUP_STEPS.map((s) => [s, "done"])), finishedAt: "2026-01-02T00:00:00.000Z" };
  render(<AppShell />);
  expect(await screen.findByRole("link", { name: "Dashboard" })).toBeTruthy();
  expect(screen.queryByLabelText(/your name/i)).toBeNull();
});

test("a household that stopped part way picks up at its next unanswered step", async () => {
  household = demoHousehold();
  progress = { features: "done", household: "done", pay: "skipped" };
  render(<AppShell />);
  expect(await screen.findByRole("heading", { name: "Your tax estimate" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
});

test("a set-up link opens one step, and finishing it goes back to Settings, Household", async () => {
  const user = userEvent.setup();
  household = demoHousehold();
  progress = { ...Object.fromEntries(SETUP_STEPS.map((s) => [s, "done"])), tax: "skipped", finishedAt: "2026-01-02T00:00:00.000Z" };
  window.location.hash = "#/setup/tax";
  render(<AppShell />);
  await screen.findByRole("heading", { name: "Your tax estimate" });
  await user.click(screen.getByRole("button", { name: "Skip for now" }));
  await waitFor(() => expect(window.location.hash).toBe("#/settings/household"));
  expect(await screen.findByRole("link", { name: "Dashboard" })).toBeTruthy();
  expect(calls.some((c) => c.url === "/api/setup/finish")).toBe(false);
});

// First steps: only a true first run switches the card on (a finished household that opens #/setup
// arrives without a start step too, so the start step is not the signal).
const begun = () => calls.filter((c) => c.url === "/api/first-steps/begin" && c.method === "POST").length;

test("the first-steps retry settles before finish starts, and never runs after it", async () => {
  household = demoHousehold();
  progress = Object.fromEntries(SETUP_STEPS.map((s) => [s, "done"]));
  beginStatus = 500;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let holdBegin = false;
  const seen: string[] = [];
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (holdBegin && (url === "/api/first-steps/begin" || url === "/api/setup/finish")) seen.push(url);
    if (url === "/api/first-steps/begin" && holdBegin) await gate;
    return original(input, init);
  }));
  render(<AppShell />);
  await screen.findByText(/The first steps card could not be switched on/);
  beginStatus = 204; holdBegin = true;
  await userEvent.setup().click(await screen.findByRole("button", { name: /make this year's budget/i }));
  await waitFor(() => expect(seen).toEqual(["/api/first-steps/begin"]));
  // The retry is still waiting: finish must not have been asked yet.
  await new Promise((r) => setTimeout(r, 50));
  expect(seen).toEqual(["/api/first-steps/begin"]);
  release();
  await screen.findByRole("link", { name: "Dashboard" });
  expect(seen).toEqual(["/api/first-steps/begin", "/api/setup/finish"]);
});

/** Holds each first-steps request until the test lets it go; records the order of begin and finish. */
function holdFirstSteps() {
  const held: (() => void)[] = [];
  const seen: string[] = [];
  let holding = false;
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (holding && (url === "/api/first-steps/begin" || url === "/api/setup/finish")) seen.push(url);
    if (url === "/api/first-steps/begin" && holding) await new Promise<void>((resolve) => held.push(resolve));
    return original(input, init);
  }));
  return { held, seen, hold: () => { holding = true; } };
}

test("a first-steps retry already under way is joined by finish, not doubled, and steps are locked while finishing", async () => {
  household = demoHousehold();
  progress = Object.fromEntries(SETUP_STEPS.map((s) => [s, "done"]));
  beginStatus = 500;
  const gate = holdFirstSteps();
  const user = userEvent.setup();
  render(<AppShell />);
  await screen.findByText(/The first steps card could not be switched on/);
  beginStatus = 204; gate.hold();
  // Answering a step starts a retry, which is still waiting when finish is pressed.
  await user.click(screen.getByRole("button", { name: "Holidays" }));
  await user.click(await screen.findByRole("button", { name: "Skip for now" }));
  await waitFor(() => expect(gate.seen).toEqual(["/api/first-steps/begin"]));
  await user.click(screen.getByRole("button", { name: "Your first budget" }));
  await user.click(await screen.findByRole("button", { name: /make this year's budget/i }));
  await new Promise((r) => setTimeout(r, 50));
  expect(gate.seen).toEqual(["/api/first-steps/begin"]);
  const steps = within(screen.getByRole("list", { name: "Set-up steps" })).getAllByRole("button") as HTMLButtonElement[];
  expect(steps.filter((b) => !b.disabled).map((b) => b.textContent)).toEqual([]);
  gate.held.forEach((release) => release());
  await screen.findByRole("link", { name: "Dashboard" });
  expect(gate.seen).toEqual(["/api/first-steps/begin", "/api/setup/finish"]);
});

test("a first-steps request that never answers does not stop the budget being made", async () => {
  household = demoHousehold();
  progress = Object.fromEntries(SETUP_STEPS.map((s) => [s, "done"]));
  beginStatus = 500;
  const gate = holdFirstSteps();
  render(<AppShell />);
  await screen.findByText(/The first steps card could not be switched on/);
  beginStatus = 204; gate.hold();
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(await screen.findByRole("button", { name: /make this year's budget/i }));
    await waitFor(() => expect(gate.seen).toEqual(["/api/first-steps/begin"]));
    expect(gate.held).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FIRST_STEPS_WAIT_MS);
    await waitFor(() => expect(gate.seen).toEqual(["/api/first-steps/begin", "/api/setup/finish"]));
  } finally {
    vi.useRealTimers();
    gate.held.forEach((release) => release());
  }
});

test("only an unfinished setup begins first steps: a true first run does", async () => {
  render(<AppShell />);
  await screen.findByRole("heading", { name: "What do you want to use?" });
  await waitFor(() => expect(begun()).toBe(1));
});

test("optional first steps failure announces recovery and never blocks Next Skip or finish", async () => {
  beginStatus = 500;
  const user = userEvent.setup();
  render(<AppShell />);
  await screen.findByRole("heading", { name: "What do you want to use?" });
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.type(await screen.findByLabelText(/your name/i), demoHousehold().youName);
  await user.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(progress.household).toBe("done"));
  expect((await screen.findByRole("status")).textContent).toContain("Settings");
  for (const title of ["How you are paid", "Your tax estimate", "Set-aside pot", "Holidays", "Link your banks", "Your accounts", "How to start filing"]) {
    await screen.findByRole("heading", { name: title });
    await user.click(screen.getByRole("button", { name: "Skip for now" }));
  }
  await user.click(await screen.findByRole("button", { name: /make this year's budget/i }));
  await waitFor(() => expect(progress.finishedAt).toBe("2026-03-10T12:00:00.000Z"));
});

test("only an unfinished setup begins first steps: a finished household reopening one step does not", async () => {
  household = demoHousehold();
  progress = { ...Object.fromEntries(SETUP_STEPS.map((s) => [s, "done"])), tax: "skipped", finishedAt: "2026-01-02T00:00:00.000Z" };
  window.location.hash = "#/setup/tax";
  render(<AppShell />);
  await screen.findByRole("heading", { name: "Your tax estimate" });
  expect(begun()).toBe(0);
});

test("only an unfinished setup begins first steps: a finished household opening #/setup does not", async () => {
  household = demoHousehold();
  progress = { finishedAt: "2026-01-02T00:00:00.000Z" };
  window.location.hash = "#/setup";
  render(<AppShell />);
  await screen.findByRole("heading", { name: "Who is in your household" });
  expect(begun()).toBe(0);
});

test("the About tab shows the app name, version, and source link", async () => {
  household = demoHousehold();
  progress = { ...Object.fromEntries(SETUP_STEPS.map((s) => [s, "done"])), finishedAt: "2026-01-02T00:00:00.000Z" };
  window.location.hash = "#/settings/about";
  render(<AppShell />);

  expect(await screen.findByRole("heading", { name: "Skallary" })).toBeTruthy();
  expect(screen.getByText(`Version ${version}`)).toBeTruthy();
  const source = screen.getByRole("link", { name: "See the source code" });
  expect(source.getAttribute("href")).toBe("https://github.com/m-mcohen/skallary");
  expect(source.getAttribute("target")).toBe("_blank");
});

test("an unfinished household upgraded mid-interview resumes at Features", async () => {
  household = demoHousehold(); progress = { household: "done", pay: "done" };
  render(<AppShell />);
  await screen.findByRole("heading", { name: "What do you want to use?" });
  expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
});

test("disabled steps are absent from resume and the interview step list", async () => {
  household = demoHousehold(); progress = { features: "done", household: "done", pay: "done", charity: "skipped" };
  featureChoices = { ...ON, taxEstimate: false, charityPot: false, holidays: false };
  render(<AppShell />);
  await screen.findByRole("heading", { name: "Link your banks" });
  const list = screen.getByRole("list", { name: "Set-up steps" });
  expect(list.textContent).not.toContain("Your tax estimate");
  expect(list.textContent).not.toContain("Set-aside pot");
  expect(list.textContent).not.toContain("Holidays");
  expect(progress.charity).toBe("skipped");
});

test("a direct disabled setup bookmark explains restoration without mounting its form", async () => {
  household = demoHousehold(); progress = { finishedAt: "2026-10-15T12:00:00.000Z" };
  featureChoices.taxEstimate = false; window.location.hash = "#/setup/tax";
  render(<AppShell />);
  expect((await screen.findByRole("link", { name: /Turn it on in Settings/ })).getAttribute("href")).toBe("#/settings/layout");
  expect(screen.queryByRole("radio", { name: "Married filing jointly" })).toBeNull();
  expect(screen.queryByText("What do you want to use?")).toBeNull();
});

test("yearly-off keeps the Yearly page for recurring charges, drops only the yearly bill cards, and the old yearly bookmark still lands there", async () => {
  household = demoHousehold(); progress = { finishedAt: "2026-10-15T12:00:00.000Z" };
  featureChoices.yearlyBills = false; window.location.hash = "#/budget/yearly";
  render(<AppShell />);
  await screen.findByRole("heading", { name: "Recurring charges" });
  expect(screen.getByText(/Yearly bills are switched off/)).toBeTruthy();
  expect(screen.getByRole("tab", { name: "Yearly" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByText("Recurring: Yearly")).toBeNull();
  expect(screen.getByRole("link", { name: "Settings, Pages and layout" }).getAttribute("href")).toBe("#/settings/layout");
  expect(screen.getByRole("tab", { name: "Monthly" })).toBeTruthy();
  expect(screen.getByRole("tab", { name: "Yearly" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Recurring charges" })).toBeTruthy();
  expect(screen.queryByText("Saved yearly bills")).toBeNull();
  expect(screen.getByRole("link", { name: "Recurring" })).toBeTruthy();
});

test("Monthly and Yearly carry no page heading of their own (the tab says which), and the old Charges link lands on Monthly", async () => {
  household = demoHousehold(); progress = { finishedAt: "2026-10-15T12:00:00.000Z" };
  window.location.hash = "#/recurring/charges";
  const first = render(<AppShell />);
  expect((await screen.findByRole("tab", { name: "Monthly" })).getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByRole("heading", { name: "Recurring: Monthly" })).toBeNull();
  expect(screen.queryByText("Recurring: Monthly")).toBeNull();
  first.unmount();
  window.location.hash = "#/recurring/yearly";
  render(<AppShell />);
  expect(await screen.findByText("Saved yearly bills")).toBeTruthy();
  expect(screen.getByRole("tab", { name: "Yearly" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByText("Recurring: Yearly")).toBeNull();
  expect(screen.getByRole("heading", { name: "Recurring charges" })).toBeTruthy();
});

test("hidden Goals keeps a wish-list bookmark while omitting both tab discovery links", async () => {
  household = demoHousehold(); progress = { finishedAt: "2026-10-15T12:00:00.000Z" };
  hiddenPages = ["goals"]; window.location.hash = "#/goals/wishlist";
  render(<AppShell />);
  await screen.findByText("Saved wishes");
  expect(screen.getByRole("link", { name: "Settings, Pages and layout" }).getAttribute("href")).toBe("#/settings/layout");
  expect(screen.queryByRole("link", { name: "Goals" })).toBeNull();
  expect(screen.queryByRole("tab", { name: "Goals" })).toBeNull();
  expect(screen.queryByRole("tab", { name: "Wish List" })).toBeNull();
});

test("a direct link to a What if page that is switched off explains it, and an ordinary page says nothing", async () => {
  household = demoHousehold(); progress = { finishedAt: "2026-10-15T12:00:00.000Z" };
  hiddenPages = ["whatif"]; window.location.hash = "#/whatif";
  const first = render(<AppShell />);
  await screen.findByText(/What-ifs are switched off/);
  expect(screen.getByRole("link", { name: "Settings, Pages and layout" }).getAttribute("href")).toBe("#/settings/layout");
  first.unmount();
  hiddenPages = []; window.location.hash = "#/goals/wishlist";
  render(<AppShell />);
  await screen.findByText("Saved wishes");
  expect(screen.queryByText(/switched off/)).toBeNull();
});

test("a direct link to any hidden page explains it, not only the extras: Forecast", async () => {
  household = demoHousehold(); progress = { finishedAt: "2026-10-15T12:00:00.000Z" };
  hiddenPages = ["forecast"]; window.location.hash = "#/forecast";
  render(<AppShell />);
  const note = await screen.findByText(/The Forecast page is hidden from the sidebar/);
  expect(note.textContent).toBe("The Forecast page is hidden from the sidebar. What you saved is kept. To show it again, go to Settings, Pages and layout.");
  expect(screen.getByRole("link", { name: "Settings, Pages and layout" }).getAttribute("href")).toBe("#/settings/layout");
});

test("a tab left on the interview is blocked once the sample is started again", async () => {
  let build = "first";
  const stop = startHeartbeat((async () => json({ ok: true, build })) as unknown as typeof fetch);
  try {
    render(<AppShell />);
    await screen.findByRole("heading", { name: "What do you want to use?" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    build = "second";
    // Coming back to the window asks the server at once.
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText("The sample was started again in a new tab. Close this tab and use the new one.")).toBeTruthy();
  } finally {
    stop();
  }
});

