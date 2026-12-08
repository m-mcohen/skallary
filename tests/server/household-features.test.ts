import { beforeEach, expect, test, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { standardPack } from "../../src/domain/starter-pack";
import { demoAccounts, demoTransactions } from "../demo";
let repo: import("../../src/data/repo.node").NodeRepository;
let features: typeof import("../../server/services/householdFeaturesService");
let settings: typeof import("../../server/services/settingsService");
beforeEach(async () => {
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "extras-test-"));
  features = await import("../../server/services/householdFeaturesService");
  settings = await import("../../server/services/settingsService");
  repo = (await import("../../server/db/openDb")).openRepo();
});
const saved = () => repo.connection().prepare("SELECT * FROM app_settings ORDER BY key").all();
test("legacy defaults are read without writes and invalid saves preserve the last choice", () => {
  repo.setSetting("setup_progress", JSON.stringify({ finishedAt: "2026-10-15T12:00:00.000Z" }));
  const before = saved();
  expect(features.getHouseholdFeatures()).toEqual(ON);
  expect(saved()).toEqual(before);
  features.setHouseholdFeatures({ ...ON, holidays: false });
  const after = saved();
  expect(() => features.setHouseholdFeatures({ ...ON, yearlyBills: "off" })).toThrow(/on or off/);
  expect(saved()).toEqual(after);
});
test("feature saves change only their setting and preserve effective accounts and transactions", async () => {
  repo.upsertAccounts(demoAccounts());
  repo.upsertTransactions(demoTransactions(), "simplefin");
  repo.setSetting("include_partner_accounts", "false");
  const read = await import("../../server/services/readService");
  const before = { settings: saved(), accounts: read.getAccounts(), transactions: read.getTransactions() };
  for (const key of Object.keys(ON)) {
    features.setHouseholdFeatures({ ...ON, [key]: false });
    expect(saved().filter((r: any) => r.key !== "household_features")).toEqual(before.settings);
    expect(read.getAccounts()).toEqual(before.accounts);
    expect(read.getTransactions()).toEqual(before.transactions);
  }
});
test("new partner assignments are refused while existing owners are kept", async () => {
  const accounts = demoAccounts().slice(0, 3).map((a, i) => ({ ...a, owner: (["me", "partner", "joint"] as const)[i] }));
  repo.upsertAccounts(accounts);
  for (const a of accounts) repo.setAccountOwner(a.id, a.owner);
  const before = repo.getAccounts();
  features.setHouseholdFeatures({ ...ON, partner: false });
  const read = await import("../../server/services/readService");
  for (const owner of ["partner", "joint"]) expect(() => read.setAccountOwner(accounts[0].id, owner)).toThrow(/Pages and layout/);
  read.setAccountOwner(accounts[1].id, "partner");
  expect(repo.getAccounts()).toEqual(before);
});
test.each(["standard-rules", "categories-only", "checklist"] as const)("charity-off %s selects categories and rules at the shared pack boundary after setup", async (choice) => {
  repo.setSetting("setup_progress", JSON.stringify({ finishedAt: "2026-10-15T12:00:00.000Z" }));
  features.setHouseholdFeatures({ ...ON, charityPot: false });
  const starter = await import("../../server/services/starterService");
  const pack = standardPack();
  pack.rules.push({ id: "helping-hands", name: "Helping Hands", match: "helping hands", category: "Charity", skips: "helping hands store" });
  const ids = choice === "checklist" ? ["helping-hands"] : undefined;
  const preview = starter.previewStarterFiling(choice, ids, pack);
  const offered = starter.starterPackSelection(pack);
  expect(offered.categories.some((c) => c.name === "Charity")).toBe(false);
  expect(offered.rules.some((r) => r.category === "Charity")).toBe(false);
  expect(starter.applyStarterFiling(choice, ids, pack)).toEqual(preview);
  expect(Object.values(repo.getCategoryMappings())).not.toContain("Charity");
  expect(repo.getCategorizationRules().filter((r) => r.toCategory === "Charity" || r.memoContains === "helping hands store")).toEqual([]);
});

test("feature routes validate before saving and answer the saved five booleans", async () => {
  const { buildApp } = await import("../../server/app");
  const server = buildApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/api/settings/household-features`;
    expect(await (await fetch(base)).json()).toEqual(ON);
    const put = (body: unknown) => fetch(base, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const good = await put({ ...ON, holidays: false });
    expect(good.status).toBe(200); expect(await good.json()).toEqual({ ...ON, holidays: false });
    const before = saved(); const bad = await put({ ...ON, yearlyBills: "off" });
    expect(bad.status).toBe(400); expect(await bad.json()).toEqual({ error: "Choose on or off for each feature." });
    expect(saved()).toEqual(before);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test("starter reads never load transaction history, and a Charity transaction leaves the pot-off rule alone", async () => {
  features.setHouseholdFeatures({ ...ON, charityPot: false });
  const starter = await import("../../server/services/starterService");
  const allRows = vi.spyOn(repo, "getTransactions").mockImplementation(() => { throw new Error("Do not load transaction history"); });
  try {
    repo.upsertAccounts(demoAccounts());
    repo.upsertTransactions([{ ...demoTransactions()[0], sourceCategory: "  cHaRiTy  " }], "simplefin");
    const before = repo.connection().prepare("SELECT * FROM transactions").all();
    starter.applyStarterFiling("categories-only");
    expect(Object.keys(repo.getCategoryMappings()).map((k) => k.toLowerCase())).not.toContain("charity");
    expect(repo.connection().prepare("SELECT * FROM transactions").all()).toEqual(before);
    expect(allRows).not.toHaveBeenCalled();
  } finally { allRows.mockRestore(); }
});
test.each(["standard-rules", "categories-only", "checklist"] as const)("with the pot off, existing Charity data is kept and a pack adds no Charity mapping, rule or hold-back: %s", async (choice) => {
  repo.setSetting("setup_progress", JSON.stringify({ finishedAt: "2026-10-15T12:00:00.000Z" }));
  features.setHouseholdFeatures({ ...ON, charityPot: false });
  repo.setCategoryMapping("Giving", "cHaRiTy");
  repo.addCategorizationRules([{ priority: 50, memoContains: "invented food bank", action: "categorize", toCategory: "Charity", note: "Mine" }]);
  repo.upsertAccounts(demoAccounts());
  repo.upsertTransactions([{ ...demoTransactions()[0], sourceCategory: "Charity" }], "simplefin");
  const mappingsBefore = repo.getCategoryMappings();
  const rulesBefore = repo.getCategorizationRules();
  const starter = await import("../../server/services/starterService");
  const pack = standardPack();
  if (!pack.categories.some((c) => c.name === "Charity")) pack.categories.push({ name: "Charity", side: "spending" });
  pack.rules.push({ id: "helping-hands", name: "Helping Hands", match: "helping hands", category: "Charity", skips: "helping hands store" });
  const ids = choice === "checklist" ? ["helping-hands"] : undefined;
  const offered = starter.starterPackSelection(pack);
  expect(offered.categories.some((c) => c.name === "Charity")).toBe(false);
  expect(offered.rules.some((r) => r.category === "Charity")).toBe(false);
  starter.applyStarterFiling(choice, ids, pack);
  const mappings = repo.getCategoryMappings();
  expect(Object.keys(mappings).filter((k) => !(k in mappingsBefore)).map((k) => mappings[k].toLowerCase())).not.toContain("charity");
  expect(Object.keys(mappings).map((k) => k.toLowerCase()).filter((k) => k === "charity")).toEqual([]);
  expect(mappings).toMatchObject(mappingsBefore);
  const added = repo.getCategorizationRules().filter((r) => !rulesBefore.some((o) => o.id === r.id));
  expect(added.filter((r) => (r.toCategory ?? "").toLowerCase() === "charity" || r.memoContains === "helping hands store")).toEqual([]);
  expect(repo.getCategorizationRules().filter((r) => rulesBefore.some((o) => o.id === r.id))).toEqual(rulesBefore);
});
test("unfinished setup cannot finish without feature confirmation and Household; finished legacy can", async () => {
  const setup = (await import("../../server/services/setupService")).setupService(() => new Date(2026, 11, 3));
  expect(() => setup.finishSetup()).toThrow(/features/i);
  expect(repo.listPlans()).toEqual([]);
  settings.setSetupStep("features", "done");
  expect(() => setup.finishSetup()).toThrow(/name/i);
  settings.setSetupStep("household", "done");
  features.setHouseholdFeatures({ ...ON, charityPot: false });
  expect(setup.finishSetup()).toEqual({ planId: "plan-2026", created: true });
  expect(Object.values(repo.getCategoryMappings())).not.toContain("Charity");
  repo.setSetting("setup_progress", JSON.stringify({ finishedAt: "2026-10-15T12:00:00.000Z" }));
  expect(setup.finishSetup()).toEqual({ planId: "plan-2026", created: false });
});
test("switching the Charity pot extra off keeps the pot's figures; only stopping the pot itself changes them", async () => {
  const salaryService = await import("../../server/services/salarySettingsService");
  const { potMonthFromPayCents, settingsMoneyIn } = await import("../../src/domain/budget-income");
  const { potTakingNothing } = await import("../../src/domain/charity-pot");
  salaryService.setIncomeSettings({ currentSalary: { kind: "gross", grossAnnualCents: 8_400_000, fromPeriod: "2026-01" } });
  settings.setCharityPotStored({ on: true, name: "Giving", kind: "percent", fixedCents: null, fixedFrom: null, counts: { me: true, partner: true, joint: true }, rateBps: 700 });
  const before = salaryService.getSalarySettings();
  const taken = potMonthFromPayCents(before, "2026-06");
  expect(taken).toBeGreaterThan(0);
  expect(taken).toBe(settingsMoneyIn(before, "2026-06").maaserCents);
  features.setHouseholdFeatures({ ...ON, charityPot: false });
  const hidden = salaryService.getSalarySettings();
  expect(hidden).toEqual(before);
  expect(potMonthFromPayCents(hidden, "2026-06")).toBe(taken);
  settings.setCharityPotStored(potTakingNothing(settings.getCharityPotStored()!));
  const stopped = salaryService.getSalarySettings();
  expect(potMonthFromPayCents(stopped, "2026-06")).toBe(0);
  expect(settingsMoneyIn(stopped, "2026-06").maaserCents).toBe(0);
  expect(settings.getCharityPotStored()).toEqual({ on: false, name: "Giving", kind: "percent", fixedCents: null, fixedFrom: null, counts: { me: true, partner: true, joint: true }, rateBps: 700 });
});
