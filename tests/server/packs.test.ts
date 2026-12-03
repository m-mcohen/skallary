// tests/server/packs.test.ts -- starter packs on the server: listing, previewing and applying.
// Each case gets its own temporary database.
import { afterEach, expect, test, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { standardPack } from "../../src/domain/starter-pack";

vi.setConfig({ testTimeout: 60000 });
let server: Server | null = null;

afterEach(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((err) => (err ? reject(err) : resolve())));
  server = null;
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
  expect(first.note).toBe("The pack's groups are now your groups. This changes how spending is grouped on What if.");
  settings.setLifestyleGroups([{ id: 1, name: "Mine", categories: ["Groceries"] }]);
  const again = packs.applyPack("family-with-a-mortgage", "categories-only");
  expect(again.groups).toBe("kept");
  expect(again.note).toBe("Your own groups were kept. The pack's groups were not applied.");
  expect(settings.getLifestyleGroupsStored()).toEqual([{ id: 1, name: "Mine", categories: ["Groceries"] }]);
});

test("applying twice adds nothing the second time", async () => {
  const { packs } = await load();
  expect(packs.applyPack("single-renter", "standard-rules").categoriesAdded).toBeGreaterThan(0);
  expect(packs.applyPack("single-renter", "standard-rules")).toMatchObject({ categoriesAdded: 0, rulesAdded: 0 });
});

test("a preview reports the same counts and writes nothing", async () => {
  const { packs, repo, settings } = await load();
  const before = JSON.stringify(snapshot(repo));
  const p = packs.previewPack("single-renter", "standard-rules");
  expect(JSON.stringify(snapshot(repo))).toBe(before);
  expect(settings.getLifestyleGroupsStored()).toBeNull();
  expect(settings.getStarterFiling()).toBeNull();
  expect(repo.getSetting("starter_pack")).toBeNull();
  expect(packs.applyPack("single-renter", "standard-rules")).toEqual(p);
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
  expect(() => packs.getPack("../secrets")).toThrow('There is no starter pack called "../secrets".');
  expect(() => packs.getPack("nope")).toThrow('There is no starter pack called "nope".');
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
