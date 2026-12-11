// @vitest-environment jsdom
// tests/ui/FilingStep.test.tsx -- the filing step of the interview: pick a starting set (a starter pack),
// then how much of it to use. The server is a stub; what the step sends is what is checked.
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import FilingStep from "../../src/ui/setup/FilingStep";
import { standardPack, type StarterPack } from "../../src/domain/starter-pack";

const noop = () => {};
let calls: { url: string; method: string; body: unknown }[];
let packListWorks: boolean;

const renter: StarterPack = {
  ...standardPack(), id: "single-renter", name: "Single renter", description: "One person renting.",
  rules: standardPack().rules.filter((r) => r.id === "costco" || r.id === "netflix"),
};
const bare: StarterPack = { ...standardPack(), id: "bare", name: "Bare bones", description: "Categories and nothing else.", rules: [] };
const summary = (p: StarterPack) => ({
  id: p.id, name: p.name, description: p.description, builtIn: true, categoryCount: p.categories.length, ruleCount: p.rules.length, problem: null,
});
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

beforeAll(() => {
  // The select list measures itself; jsdom has no ResizeObserver.
  class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = ResizeObserverStub;
});

beforeEach(() => {
  calls = [];
  packListWorks = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (url === "/api/packs") {
      return packListWorks
        ? json([summary(standardPack()), summary(renter), summary(bare), { ...summary(standardPack()), id: "broken.json", name: "broken.json", problem: "The file is not valid JSON." }])
        : json({ error: "not available" }, 500);
    }
    if (url === "/api/packs/standard-us-household?forSetup=1") return json(standardPack());
    if (url === "/api/packs/single-renter?forSetup=1") return json(renter);
    if (url === "/api/packs/bare?forSetup=1") return json(bare);
    if (/^\/api\/packs\/[\w-]+\/apply$/.test(url)) return json({ categoriesAdded: 3, rulesAdded: 1, groups: "standard", note: null });
    return json({ error: "not in this test" }, 500);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const applies = () => calls.filter((c) => c.method === "POST");

async function pick(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("combobox", { name: "Starting set" }));
  await user.click(await screen.findByRole("option", { name }));
}

test("the step lists the packs and starts on the standard one", async () => {
  const user = userEvent.setup();
  render(<FilingStep onDone={noop} onSkip={noop} />);
  const box = screen.getByRole("combobox", { name: "Starting set" });
  expect(box.textContent).toContain("Standard US household");
  expect(screen.getByText(standardPack().description)).toBeTruthy();
  const std = standardPack();
  expect(await screen.findByText(`${std.categories.length} categories, ${std.rules.length} store rules`)).toBeTruthy();
  await user.click(box);
  expect(await screen.findByRole("option", { name: "Single renter" })).toBeTruthy();
  // A file with a problem is not offered.
  expect(screen.queryByRole("option", { name: "broken.json" })).toBeNull();
});

test("choosing Single renter and Next applies that pack with the chosen filing", async () => {
  const user = userEvent.setup();
  const onDone = vi.fn();
  render(<FilingStep onDone={onDone} onSkip={noop} />);
  await pick(user, "Single renter");
  await screen.findByText("One person renting.");
  await user.click(screen.getByRole("button", { name: "Start filing this way" }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(applies()).toEqual([{ url: "/api/packs/single-renter/apply", method: "POST", body: { choice: "standard-rules" } }]);
});

test("Skip applies the chosen pack with categories only", async () => {
  const user = userEvent.setup();
  const onSkip = vi.fn();
  render(<FilingStep onDone={noop} onSkip={onSkip} />);
  await pick(user, "Single renter");
  await screen.findByText("One person renting.");
  await user.click(screen.getByRole("button", { name: "Skip for now" }));
  await waitFor(() => expect(onSkip).toHaveBeenCalled());
  expect(applies()).toEqual([{ url: "/api/packs/single-renter/apply", method: "POST", body: { choice: "categories-only" } }]);
});

test("the checklist lists the chosen pack's stores, not the standard ones", async () => {
  const user = userEvent.setup();
  render(<FilingStep onDone={noop} onSkip={noop} />);
  await pick(user, "Single renter");
  await screen.findByText("One person renting.");
  await user.click(screen.getByRole("radio", { name: "Categories, and I pick the stores" }));
  const boxes = await screen.findAllByRole("checkbox");
  expect(boxes.map((b) => b.getAttribute("aria-label") ?? b.closest("label")?.textContent).sort()).toEqual(["Costco", "Netflix"]);
  await user.click(screen.getByRole("checkbox", { name: "Costco" }));
  await user.click(screen.getByRole("button", { name: "File 1 store this way" }));
  await waitFor(() => expect(applies()).toHaveLength(1));
  expect(applies()[0]).toEqual({ url: "/api/packs/single-renter/apply", method: "POST", body: { choice: "checklist", ruleIds: ["costco"] } });
});

test("a pack with no rules offers only Categories only", async () => {
  const user = userEvent.setup();
  render(<FilingStep onDone={noop} onSkip={noop} />);
  await pick(user, "Bare bones");
  await screen.findByText("Categories and nothing else.");
  const group = screen.getAllByRole("radio");
  expect(group.map((r) => r.getAttribute("aria-label"))).toEqual(["Categories only"]);
  await user.click(screen.getByRole("button", { name: "Start filing this way" }));
  await waitFor(() => expect(applies()).toHaveLength(1));
  expect(applies()[0].body).toEqual({ choice: "categories-only" });
});

test("when the pack list cannot be read the step still applies the standard pack", async () => {
  packListWorks = false;
  const user = userEvent.setup();
  const onDone = vi.fn();
  render(<FilingStep onDone={onDone} onSkip={noop} />);
  await waitFor(() => expect(calls.some((c) => c.url === "/api/packs")).toBe(true));
  expect(screen.getByRole("combobox", { name: "Starting set" }).textContent).toContain("Standard US household");
  await user.click(screen.getByRole("button", { name: "Start filing this way" }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(applies()).toEqual([{ url: "/api/packs/standard-us-household/apply", method: "POST", body: { choice: "standard-rules" } }]);
  expect(within(document.body).queryByRole("alert")).toBeNull();
});

test("the starting set and filing choices have associated explanations and disclose group changes", async () => {
  const user = userEvent.setup();
  render(<FilingStep onDone={noop} onSkip={noop} />);
  await pick(user, "Single renter");
  await screen.findByText("One person renting.");
  const box = screen.getByRole("combobox", { name: "Starting set" });
  expect(box).toHaveAccessibleDescription(`One person renting. ${renter.categories.length} categories, ${renter.rules.length} store rules`);
  const group = screen.getByRole("radiogroup", { name: "How much of this starting set to use" });
  expect(within(group).getByRole("radio", { name: "Categories only" })).toHaveAccessibleDescription("You file each purchase yourself.");
  expect(within(group).getByRole("radio", { name: "Categories, with purchases at well-known stores filed for you" })).toHaveAccessibleDescription("For example, a purchase at a national grocery chain goes under Groceries.");
  expect(within(group).getByRole("radio", { name: "Categories, and I pick the stores" })).toHaveAccessibleDescription("Tick the stores you use from a list.");
  expect(screen.getByText("Lifestyle groups are the headings What if gathers spending lines under. They change no amounts. If this set has its own groups and you have not saved yours, its groups become yours, whichever filing choice you pick.")).toBeTruthy();
});
