// tests/server/packs.test.ts -- starter packs on the server: listing, previewing and applying.
// Each case gets its own temporary database.
import { afterEach, expect, test, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { standardPack } from "../../src/domain/starter-pack";
import { STANDARD_CATEGORIES } from "../../src/domain/starter-set";
import { parseDollarsToCents } from "../../src/domain/money";

vi.mock("node:fs", async (original) => {
  const actual = await original<typeof fs>();
  return { ...actual, readdirSync: vi.fn(actual.readdirSync), readFileSync: vi.fn(actual.readFileSync),
    statSync: vi.fn(actual.statSync), lstatSync: vi.fn(actual.lstatSync), realpathSync: vi.fn(actual.realpathSync), existsSync: vi.fn(actual.existsSync) };
});

vi.setConfig({ testTimeout: 60000 });
let server: Server | null = null;
const savedLocal = process.env.LOCALAPPDATA;

afterEach(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((err) => (err ? reject(err) : resolve())));
  server = null;
  vi.restoreAllMocks();
  vi.resetAllMocks();
  if (savedLocal === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = savedLocal;
});

async function load() {
  vi.resetModules();
  const base = mkdtempSync(join(tmpdir(), "fin-packs-"));
  process.env.LOCALAPPDATA = base;
  const repo = (await import("../../server/db/openDb.js")).openRepo();
  return {
    base,
    repo,
    packs: await import("../../server/services/packService.js"),
    starter: await import("../../server/services/starterService.js"),
    settings: await import("../../server/services/settingsService.js"),
  };
}

const snapshot = (repo: Awaited<ReturnType<typeof load>>["repo"]) => ({
  mappings: repo.getCategoryMappings(),
  rules: repo.getCategorizationRules().map(({ id: _id, ...rest }) => rest),
});
const storedState = (repo: Awaited<ReturnType<typeof load>>["repo"]) => ({
  mappings: repo.getCategoryMappings(), rules: repo.getCategorizationRules(),
  settings: repo.connection().prepare("SELECT * FROM app_settings ORDER BY key").all(),
});

test("applying the standard pack gives exactly what today's standard rules give", async () => {
  const a = await load();
  a.starter.applyStarterFiling("standard-rules");
  const expected = snapshot(a.repo);
  const b = await load();
  const outcome = b.packs.applyPack("standard-us-household", "standard-rules");
  expect(snapshot(b.repo)).toEqual(expected);
  expect(b.settings.getLifestyleGroupsStored()).toBeNull();
  expect(outcome).toMatchObject({ groups: "standard", note: null });
  expect(b.repo.getSetting("starter_pack")).toBe("standard-us-household");
  expect(b.settings.getStarterFiling()).toBe("standard-rules");
});

test("a pack with its own groups saves them once, and a second apply keeps the household's own", async () => {
  const { packs, settings } = await load();
  const first = packs.applyPack("single-renter", "categories-only");
  expect(first.groups).toBe("saved");
  expect(first.note).toBe("Your lifestyle groups, the headings What if gathers spending lines under, are now the pack's groups. No amounts changed.");
  settings.setLifestyleGroups([{ id: 1, name: "Mine", categories: ["Groceries"] }]);
  const again = packs.applyPack("family-with-a-mortgage", "categories-only");
  expect(again.groups).toBe("kept");
  expect(again.note).toBe("You have your own lifestyle groups, so they were kept and the pack's groups were not used.");
  expect(settings.getLifestyleGroupsStored()).toEqual([{ id: 1, name: "Mine", categories: ["Groceries"] }]);
});

test("applying twice adds nothing the second time", async () => {
  const { packs, repo } = await load();
  expect(packs.applyPack("single-renter", "standard-rules").categoriesAdded).toBeGreaterThan(0);
  const before = storedState(repo);
  expect(packs.applyPack("single-renter", "standard-rules")).toMatchObject({ categoriesAdded: 0, rulesAdded: 0 });
  expect(storedState(repo)).toEqual(before);
});

test("a preview reports the same counts and writes nothing", async () => {
  const { packs, repo, settings } = await load();
  const before = JSON.stringify(snapshot(repo));
  const p = packs.previewPack("single-renter", "standard-rules");
  expect(p.note).toBe("It would also make the pack's groups your lifestyle groups, the headings What if gathers spending lines under. No amounts would change.");
  expect(JSON.stringify(snapshot(repo))).toBe(before);
  expect(settings.getLifestyleGroupsStored()).toBeNull();
  expect(settings.getStarterFiling()).toBeNull();
  expect(repo.getSetting("starter_pack")).toBeNull();
  expect(packs.applyPack("single-renter", "standard-rules")).toEqual({ ...p, note: "Your lifestyle groups, the headings What if gathers spending lines under, are now the pack's groups. No amounts changed." });
});

test("a preview names the categories and store rules it would add, and leaves Charity out with the Charity pot off", async () => {
  const { packs, repo } = await load();
  repo.setCategoryMapping("Groceries", "Groceries");
  const p = packs.previewPack("single-renter", "standard-rules");
  expect(p.categories).toHaveLength(p.categoriesAdded);
  expect(p.categories).not.toContain("Groceries");
  expect(p.categories).toContain("Rent");
  expect(p.rules.length).toBeGreaterThan(0);
  expect(p.rules.length).toBeLessThanOrEqual(p.rulesAdded);
  expect(p.rules.every((r) => typeof r.name === "string" && typeof r.category === "string")).toBe(true);
  expect(packs.previewPack("single-renter", "categories-only").rules).toEqual([]);
  const features = await import("../../server/services/householdFeaturesService.js");
  features.setHouseholdFeatures({ ...features.getHouseholdFeatures(), charityPot: false });
  const off = packs.previewPack("single-renter", "standard-rules");
  expect(off.categories).not.toContain("Charity");
  expect(off.rules.some((r) => r.category === "Charity")).toBe(false);
});

test("a household's own pack file is listed, and a broken one is listed with its problem", async () => {
  const { base, packs } = await load();
  const dir = join(base, "skallary", "packs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "mine.json"), JSON.stringify({ ...standardPack(), id: "mine", name: "Mine" }));
  writeFileSync(join(dir, "broken.json"), "{");
  writeFileSync(join(dir, "copy.json"), JSON.stringify({ ...standardPack(), id: "single-renter" }));
  const list = packs.listPacks();
  expect(list.slice(0, 3).map((p) => p.id)).toEqual(["family-with-a-mortgage", "single-renter", "standard-us-household"]);
  expect(list.slice(0, 3).every((p) => p.builtIn && p.problem === null)).toBe(true);
  expect(list.find((p) => p.id === "mine")).toMatchObject({ builtIn: false, problem: null, name: "Mine" });
  expect(list.find((p) => p.id === "broken.json")).toMatchObject({ problem: "The file is not valid JSON." });
  expect(list.find((p) => p.id === "copy.json")?.problem).toBe("This file has the same id as a built-in pack. Give it another id.");
  expect(packs.getPack("mine").name).toBe("Mine");
  expect(() => packs.getPack("broken.json")).toThrow('There is no starter pack called "broken.json".');
});

test("an id that is not a plain pack id never reaches the disk", async () => {
  const { packs } = await load();
  const calls = [fs.existsSync, fs.readdirSync, fs.statSync, fs.lstatSync, fs.realpathSync, fs.readFileSync];
  calls.forEach((f) => vi.mocked(f).mockClear());
  expect(() => packs.getPack("../secrets")).toThrow('There is no starter pack called "../secrets".');
  calls.forEach((f) => expect(f).not.toHaveBeenCalled());
  expect(() => packs.getPack("nope")).toThrow('There is no starter pack called "nope".');
});

test("a group-save failure rolls back the entire pack application", async () => {
  const { packs, repo } = await load();
  repo.setCategoryMapping("Example", "Shopping");
  repo.setSetting("starter_pack", "previous-pack");
  repo.setSetting("starter_filing", "categories-only");
  const before = storedState(repo);
  const save = repo.setSetting.bind(repo);
  vi.spyOn(repo, "setSetting").mockImplementation((key, value) => {
    save(key, value);
    if (key === "lifestyle_groups") throw new Error("Invented group storage failure");
  });
  expect(() => packs.applyPack("single-renter", "standard-rules")).toThrow("Invented group storage failure");
  expect(storedState(repo)).toEqual(before);
});

test("packs preserve existing hold-back rules across packs and leave budget amounts alone", async () => {
  const { packs, repo } = await load();
  repo.createPlan({ id: "p", name: "Invented", startDate: "2026-01-01", endDate: "2026-12-31" });
  repo.setBudgetLine({ planId: "p", planningCategory: "Groceries", period: null, amountCents: parseDollarsToCents("150"), source: "you" });
  repo.setCategoryMapping("Groceries", "Food at home");
  packs.applyPack("single-renter", "checklist", ["uber"]);
  const rules = repo.getCategorizationRules();
  expect(rules.find((r) => r.memoContains === "uber eats")).toMatchObject({ toCategory: null });
  const budget = repo.getBudgetLines("p");
  const mappings = repo.getCategoryMappings();
  packs.applyPack("family-with-a-mortgage", "standard-rules");
  const stored = repo.getCategorizationRules();
  rules.forEach((rule) => expect(stored.find((r) => r.id === rule.id)).toEqual(rule));
  expect(stored.filter((r) => r.memoContains === "uber eats")).toEqual(rules.filter((r) => r.memoContains === "uber eats"));
  Object.entries(mappings).forEach(([name, dest]) => expect(repo.getCategoryMappings()[name]).toBe(dest));
  expect(repo.getBudgetLines("p")).toEqual(budget);
  expect(repo.getCategoryMappings()["Property Tax"]).toBe("Property Tax");
});

test("Set up budget includes installed spending categories, with and without a pack", async () => {
  const { packs, repo } = await load();
  const { setupService } = await import("../../server/services/setupService.js");
  const setup = setupService(() => new Date("2026-11-15T12:00:00Z"));
  repo.createPlan({ id: "p", name: "Invented", startDate: "2026-01-01", endDate: "2026-12-31" });
  const names = () => setup.suggestions("p").map((s) => s.planningCategory).sort();
  // Uncategorized is a category to file from, never a budget line (setupService).
  expect(names()).toEqual(STANDARD_CATEGORIES.filter((c) => c.side === "spending" && c.name !== "Uncategorized").map((c) => c.name).sort());
  repo.setSetting("starter_filing", "categories-only");
  repo.setCategoryMapping("Custom source", "Example hobby");
  repo.setCategoryMapping("Salary", "Paychecks");
  repo.setCategoryMapping("Saving", "Retirement");
  expect(names()).toEqual(["Example hobby"]);
  packs.applyPack("family-with-a-mortgage", "categories-only");
  expect(names()).toEqual([...new Set(["Example hobby", ...packs.getPack("family-with-a-mortgage").categories.filter((c) => c.side === "spending" && c.name !== "Uncategorized").map((c) => c.name)])].sort());
});

test("a pack file with an invalid id cannot be used", async () => {
  const { packs, base } = await load();
  const dir = join(base, "skallary", "packs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "invalid.json"), JSON.stringify({ ...standardPack(), id: "../outside" }));
  expect(packs.listPacks().find((p) => p.id === "invalid.json")?.problem).toContain("lower case letters");
  expect(() => packs.getPack("invalid")).toThrow();
});

test("a household pack stores charity and paychecks with the standard spelling", async () => {
  const { packs, base, repo } = await load();
  const dir = join(base, "skallary", "packs");
  mkdirSync(dir, { recursive: true });
  const pack = standardPack();
  pack.id = "lowercase";
  pack.categories.forEach((c) => { c.name = c.name.toLowerCase(); });
  writeFileSync(join(dir, "lowercase.json"), JSON.stringify(pack));
  packs.applyPack("lowercase", "standard-rules");
  const mappings = repo.getCategoryMappings();
  expect(mappings.Charity).toBe("Charity");
  expect(mappings.Paychecks).toBe("Paychecks");
  expect(mappings.charity).toBeUndefined();
  expect(mappings.paychecks).toBeUndefined();
});

test.each(["link", "outside"])("a pack entry that is %s is refused before reading its contents", async (kind) => {
  const { packs, base } = await load();
  const dir = join(base, "skallary", "packs");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "unsafe.json");
  writeFileSync(file, JSON.stringify({ ...standardPack(), id: "unsafe" }));
  if (kind === "link") {
    const actual = vi.mocked(fs.lstatSync).getMockImplementation()!;
    vi.mocked(fs.lstatSync).mockImplementation(((path: fs.PathLike) => path === file
      ? { isSymbolicLink: () => true } : actual(path)) as typeof fs.lstatSync);
  } else {
    const actual = vi.mocked(fs.realpathSync).getMockImplementation()!;
    vi.mocked(fs.realpathSync).mockImplementation(((path: fs.PathLike) => path === file
      ? join(base, "outside.json") : actual(path)) as typeof fs.realpathSync);
  }
  vi.mocked(fs.readFileSync).mockClear();
  expect(packs.listPacks().find((p) => p.id === "unsafe.json")?.problem).toBe("Pack files must be regular files inside the packs folder, not links.");
  expect(vi.mocked(fs.readFileSync).mock.calls.some(([path]) => path === file)).toBe(false);
  expect(() => packs.getPack("unsafe")).toThrow();
});

test("the routes list, preview and apply, and refuse what is wrong with a plain message", async () => {
  await load();
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>((resolve) => {
    server = buildApp().listen(0, "127.0.0.1", () => resolve());
  });
  const url = `http://127.0.0.1:${(server!.address() as AddressInfo).port}/api`;
  const list = await (await fetch(`${url}/packs`)).json();
  expect(list.map((p: { id: string }) => p.id)).toContain("single-renter");
  expect((await (await fetch(`${url}/packs/single-renter`)).json()).name).toBe("Single renter");
  const preview = await (await fetch(`${url}/packs/single-renter/preview?choice=categories-only`)).json();
  expect(preview.categoriesAdded).toBeGreaterThan(0);
  const post = (path: string, body: unknown) =>
    fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const applied = await post("/packs/single-renter/apply", { choice: "categories-only" });
  expect(applied.status).toBe(200);
  expect(await applied.json()).toMatchObject({ categoriesAdded: preview.categoriesAdded, rulesAdded: 0 });
  const missing = await post("/packs/nope/apply", { choice: "categories-only" });
  expect(missing.status).toBe(400);
  expect((await missing.json()).error).toBe('There is no starter pack called "nope".');
  expect((await post("/packs/single-renter/apply", { choice: "everything" })).status).toBe(400);
  expect((await post("/packs/single-renter/apply", { choice: "checklist", ruleIds: ["no-such-rule"] })).status).toBe(400);
});

test("a pack's own categories and rules stand in for the standard ones", async () => {
  const { packs, repo } = await load();
  packs.applyPack("single-renter", "standard-rules");
  const mapped = Object.keys(repo.getCategoryMappings());
  expect(mapped).toContain("Rent");
  expect(mapped).not.toContain("Child Care");
  expect(repo.getCategorizationRules().some((r) => r.memoContains === "home depot")).toBe(false);
  expect(() => packs.applyPack("single-renter", "checklist", ["home-depot"])).toThrow("One of the ticked rules is not a starter rule.");
  packs.applyPack("family-with-a-mortgage", "checklist", ["costco"]);
  expect(Object.keys(repo.getCategoryMappings())).toContain("Property Tax");
  expect(repo.getCategorizationRules().filter((r) => r.memoContains === "costco").length).toBe(1);
});

test("a preview names every rule the apply adds, the one that leaves Uber Eats unfiled included", async () => {
  const { packs, repo } = await load();
  const before = repo.getCategorizationRules().length;
  const p = packs.previewPack("standard-us-household", "checklist", ["uber"]);
  expect(p.rules).toEqual([{ name: "Uber", category: "Taxi & Ride Shares" }]);
  expect(p.unfiled).toEqual([{ name: "Uber Eats", store: "Uber" }]);
  const { packOutcomeWords } = await import("../../src/domain/starter-pack");
  expect(packOutcomeWords(p, false)).toContain("It would also add a rule that leaves Uber Eats unfiled, so the Uber rule does not file it.");
  const applied = packs.applyPack("standard-us-household", "checklist", ["uber"]);
  expect(applied.unfiled).toEqual(p.unfiled);
  const added = repo.getCategorizationRules().slice(before);
  expect(added).toHaveLength(p.rules.length + p.unfiled.length);
  expect(added.find((r) => r.toCategory === null)?.memoContains).toBe("uber eats");
  // Ticking Uber Eats too leaves nothing unfiled.
  const both = (await load()).packs.previewPack("standard-us-household", "checklist", ["uber", "uber-eats"]);
  expect(both.unfiled).toEqual([]);
});
