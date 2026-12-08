// @vitest-environment jsdom
// tests/ui/StarterPacksSettings.test.tsx -- Settings, Starter packs: a preview names what a pack would add
// before anything changes, and Add asks first. The server is a stub; values invented.
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import StarterPacksSettings from "../../src/ui/StarterPacksSettings";
import { standardPack, type StarterPack } from "../../src/domain/starter-pack";

let calls: { url: string; method: string; body: unknown }[];
// When set, a checklist preview waits until the test releases it.
let holdChecklist: (() => void)[] | null;
const renter: StarterPack = {
  ...standardPack(), id: "single-renter", name: "Single renter", description: "One person renting.",
  rules: standardPack().rules.filter((r) => r.id === "costco" || r.id === "netflix"),
};
const summary = (p: StarterPack) => ({ id: p.id, name: p.name, description: p.description, builtIn: true, categoryCount: p.categories.length, ruleCount: p.rules.length, problem: null });
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
const previewOf = (url: string) => {
  const q = new URL(url, "http://x").searchParams;
  return outcomeOf(q.get("choice"), q.get("ruleIds")?.split(","));
};
// What the pack adds for a choice and ticked stores: the preview's answer, and apply's, as the server does.
const outcomeOf = (choice: string | null, ruleIds: string[] | undefined) => {
  if (choice === "categories-only") return { categoriesAdded: 1, rulesAdded: 0, categories: ["Pets"], rules: [], groups: "standard", note: null };
  if (choice === "checklist") {
    // Exactly the ticked stores, so a test can tell which ones were previewed and added.
    const ids = ruleIds ?? [];
    const rules = renter.rules.filter((r) => ids.includes(r.id)).map((r) => ({ name: r.name, category: r.category }));
    return { categoriesAdded: 1, rulesAdded: rules.length, categories: ["Pets"], rules, groups: "standard", note: null };
  }
  return { categoriesAdded: 2, rulesAdded: 2, categories: ["Pets", "Rent"], rules: [{ name: "Costco", category: "Groceries" }, { name: "Netflix", category: "Entertainment & Recreation" }], groups: "saved",
    note: "It would also make the pack's groups your lifestyle groups, the headings What if gathers spending lines under. No amounts would change." };
};

beforeAll(() => {
  class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = ResizeObserverStub;
});
beforeEach(() => {
  calls = []; holdChecklist = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (url === "/api/packs") return json([summary(standardPack()), summary(renter), { ...summary(standardPack()), id: "broken.json", name: "broken.json", problem: "The file is not valid JSON." }]);
    if (url === "/api/packs/standard-us-household?forSetup=1") return json(standardPack());
    if (url === "/api/packs/single-renter?forSetup=1") return json(renter);
    if (url.includes("/preview?")) {
      if (holdChecklist && url.includes("choice=checklist")) { const held = holdChecklist; return new Promise<Response>((done) => held.push(() => done(json(previewOf(url))))); }
      return json(previewOf(url));
    }
    if (url.endsWith("/apply")) { const b = body as { choice: string; ruleIds?: string[] }; return json(outcomeOf(b.choice, b.ruleIds)); }
    return json({ error: "not in this test" }, 500);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const writes = () => calls.filter((c) => c.method !== "GET");

test("the preview names the categories and rules before anything changes, and Add asks first", async () => {
  const user = userEvent.setup();
  const onChanged = vi.fn();
  render(<StarterPacksSettings onChanged={onChanged} />);
  await user.click(screen.getByRole("combobox", { name: "Starter pack" }));
  await user.click(await screen.findByRole("option", { name: "Single renter" }));
  expect(await screen.findByText("It would add 2 categories: Pets and Rent.")).toBeVisible();
  expect(screen.getByText("It would add 2 rules that file purchases for you: Costco under Groceries and Netflix under Entertainment & Recreation.")).toBeVisible();
  expect(screen.getByText(/lifestyle groups, the headings What if gathers spending lines under/)).toBeVisible();
  expect(screen.getByText("broken.json cannot be used: The file is not valid JSON.")).toBeVisible();
  expect(writes()).toEqual([]);

  await user.click(screen.getByRole("button", { name: "Add from this pack" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText('Add from "Single renter"?')).toBeVisible();
  expect(dialog).toHaveTextContent("New store rules are listed under Settings, Bank connection, and a new category shows in Settings, Mappings once a purchase is filed under it.");
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(writes()).toEqual([]);

  await user.click(screen.getByRole("button", { name: "Add from this pack" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Add" }));
  await waitFor(() => expect(writes()).toEqual([{ url: "/api/packs/single-renter/apply", method: "POST", body: { choice: "standard-rules" } }]));
  expect(await screen.findByText('Added from "Single renter".')).toBeVisible();
  expect(screen.getByText("Added 2 categories: Pets and Rent.")).toBeVisible();
  // The result, not only the confirmation, says where the new rules and categories show up.
  expect(within(screen.getByRole("status")).getByText("New store rules are listed under Settings, Bank connection, and a new category shows in Settings, Mappings once a purchase is filed under it.")).toBeVisible();
  expect(onChanged).toHaveBeenCalledOnce();
});

test("the store list previews the ticked stores, then adds them as a checklist", async () => {
  const user = userEvent.setup();
  render(<StarterPacksSettings />);
  await user.click(screen.getByRole("combobox", { name: "Starter pack" }));
  await user.click(await screen.findByRole("option", { name: "Single renter" }));
  await screen.findByText("One person renting.");
  await user.click(screen.getByRole("radio", { name: "Categories, and I pick the stores" }));
  await user.click(await screen.findByRole("checkbox", { name: "Costco" }));
  await user.click(screen.getByRole("button", { name: "See what 1 store would add" }));
  expect(await screen.findByText("It would add 1 rule that files purchases for you: Costco under Groceries.")).toBeVisible();
  expect(calls.some((c) => c.url === "/api/packs/single-renter/preview?choice=checklist&ruleIds=costco")).toBe(true);
  expect(writes()).toEqual([]);
  await user.click(screen.getByRole("button", { name: "Add from this pack" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Add" }));
  await waitFor(() => expect(writes()).toEqual([{ url: "/api/packs/single-renter/apply", method: "POST", body: { choice: "checklist", ruleIds: ["costco"] } }]));
});

test("changing the ticks clears the preview, so Add never adds stores that were not previewed", async () => {
  const user = userEvent.setup();
  render(<StarterPacksSettings />);
  await user.click(screen.getByRole("combobox", { name: "Starter pack" }));
  await user.click(await screen.findByRole("option", { name: "Single renter" }));
  await screen.findByText("One person renting.");
  await user.click(screen.getByRole("radio", { name: "Categories, and I pick the stores" }));
  await user.click(await screen.findByRole("checkbox", { name: "Costco" }));
  await user.click(screen.getByRole("button", { name: "See what 1 store would add" }));
  await screen.findByText("It would add 1 rule that files purchases for you: Costco under Groceries.");
  await user.click(screen.getByRole("checkbox", { name: "Costco" }));
  await user.click(screen.getByRole("checkbox", { name: "Netflix" }));
  expect(screen.queryByRole("button", { name: "Add from this pack" })).toBeNull();
  expect(screen.queryByText("It would add 1 rule that files purchases for you: Costco under Groceries.")).toBeNull();
  await user.click(screen.getByRole("button", { name: "See what 1 store would add" }));
  // What is shown is what Add adds: Netflix, previewed, then applied.
  expect(await screen.findByText("It would add 1 rule that files purchases for you: Netflix under Entertainment & Recreation.")).toBeVisible();
  expect(screen.queryByText(/Costco under Groceries/)).toBeNull();
  await user.click(await screen.findByRole("button", { name: "Add from this pack" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Add" }));
  await waitFor(() => expect(writes()).toEqual([{ url: "/api/packs/single-renter/apply", method: "POST", body: { choice: "checklist", ruleIds: ["netflix"] } }]));
  // The result names what was added, and it is what the preview named: Netflix alone.
  const result = await screen.findByRole("status");
  expect(within(result).getByText("Added 1 rule that files purchases for you: Netflix under Entertainment & Recreation.")).toBeVisible();
  expect(result).not.toHaveTextContent("Costco");
});

test("a store-list preview still on its way when the choice changes and comes back is dropped, not shown", async () => {
  const user = userEvent.setup();
  holdChecklist = [];
  render(<StarterPacksSettings />);
  await user.click(screen.getByRole("combobox", { name: "Starter pack" }));
  await user.click(await screen.findByRole("option", { name: "Single renter" }));
  await screen.findByText("One person renting.");
  await user.click(screen.getByRole("radio", { name: "Categories, and I pick the stores" }));
  await user.click(await screen.findByRole("checkbox", { name: "Costco" }));
  await user.click(screen.getByRole("button", { name: "See what 1 store would add" }));
  await waitFor(() => expect(holdChecklist).toHaveLength(1));
  // Leave the store list and come back before the answer arrives: the ticks start over.
  await user.click(screen.getByRole("radio", { name: "Categories only" }));
  await screen.findByText("It would add 1 category: Pets.");
  await user.click(screen.getByRole("radio", { name: "Categories, and I pick the stores" }));
  expect(await screen.findByRole("checkbox", { name: "Costco" })).not.toBeChecked();
  await act(async () => { holdChecklist![0](); await new Promise((r) => setTimeout(r, 20)); });
  expect(screen.queryByText(/Costco under Groceries/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Add from this pack" })).toBeNull();
  expect(writes()).toEqual([]);
});
