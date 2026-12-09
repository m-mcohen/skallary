import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_IDS, buildDemo } from "../../demo/household.js";
import { SAMPLE_STAMP_KEY, SAMPLE_WALKTHROUGH_KEY } from "../../src/domain/sample-data.js";
import { localDateIso } from "../../src/domain/period.js";
import { addMonths } from "../../src/domain/scenario.js";

// Each test opens its own made-up database in the temp folder; the modules are loaded afresh.
const savedLocal = process.env.LOCALAPPDATA;
afterEach(() => { process.env.LOCALAPPDATA = savedLocal; });

type Kind = "real" | "filled" | "walkthrough";

async function fresh(kind: Kind = "filled") {
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "sample-history-"));
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  if (kind !== "real") repo.setSetting(SAMPLE_STAMP_KEY, "true");
  if (kind === "walkthrough") repo.setSetting(SAMPLE_WALKTHROUGH_KEY, "true");
  const { loadSampleBank } = await import("../../demo/sample-bank.js");
  const { writeSampleHistory } = await import("../../demo/sample-history.js");
  const { writeYearly } = await import("../../demo/write-yearly.js");
  return { repo, loadSampleBank, writeSampleHistory, writeYearly };
}

/** What the filled build does: bank, the current budget, then the earlier years. */
async function filled(endMonth: string) {
  const f = await fresh();
  const demo = buildDemo({ endMonth, through: `${endMonth}-28` });
  f.loadSampleBank(f.repo, demo);
  f.repo.startPlanWithLines(demo.plan, demo.budgetLines.map((l) => ({ line: l.planningCategory, amountCents: l.amountCents, source: "you" as const })), `${demo.plan.startDate}T12:00:00.000Z`);
  return { ...f, demo };
}

describe("the earlier years' budgets", () => {
  it("gives each earlier year of the history a budget with usable every-month lines", async () => {
    const { repo, demo, writeSampleHistory } = await filled("2026-10");
    writeSampleHistory(repo, demo, demo.plan.id);
    expect(repo.listPlans().map((p) => p.id).sort()).toEqual(["demo-2024", "demo-2025", "demo-2026"]);
    const lines = (id: string) => Object.fromEntries(repo.getBudgetLines(id).map((l) => [l.planningCategory, l.amountCents]));
    const [y24, y25, y26] = [lines("demo-2024"), lines("demo-2025"), lines("demo-2026")];
    expect(Object.keys(y25).sort()).toEqual(Object.keys(y26).sort());
    expect(Object.keys(y24).sort()).toEqual(Object.keys(y26).sort());
    // Prices step up from year to year; the charity line is a choice, not a price.
    for (const line of ["Rent", "Groceries", "Utilities", "Phone"]) {
      expect(y25[line], line).toBeLessThan(y26[line]);
      expect(y24[line], line).toBeLessThan(y25[line]);
    }
    expect(y25.Charity).toBe(y26.Charity);
    expect(Object.values(y25).every((c) => c > 0 && c % 50 === 0)).toBe(true);
    expect(repo.getPlan("demo-2025")).toMatchObject({ name: "2025 budget", startDate: "2025-01-01", endDate: "2025-12-31" });
  });

  it("covers a history that spans parts of three calendar years", async () => {
    const { repo, demo, writeSampleHistory } = await filled("2026-06");
    expect(demo.firstMonth).toBe("2024-07");
    writeSampleHistory(repo, demo, demo.plan.id);
    expect(repo.listPlans().map((p) => p.startDate.slice(0, 4)).sort()).toEqual(["2024", "2025", "2026"]);
  });

  it("never changes the current budget, and a second run changes nothing", async () => {
    const { repo, demo, writeSampleHistory } = await filled("2026-10");
    // The household changed a line by hand before the history was written.
    repo.changeLineFrom(demo.plan.id, "Groceries", "2026-09", 71_000);
    const snapshot = () => JSON.stringify([repo.listPlans(), ...repo.listPlans().map((p) => [repo.getBudgetLines(p.id), repo.listBudgetChanges(p.id)])]);
    const before = JSON.stringify([repo.getPlan(demo.plan.id), repo.getBudgetLines(demo.plan.id), repo.listBudgetChanges(demo.plan.id)]);
    writeSampleHistory(repo, demo, demo.plan.id);
    expect(JSON.stringify([repo.getPlan(demo.plan.id), repo.getBudgetLines(demo.plan.id), repo.listBudgetChanges(demo.plan.id)])).toBe(before);
    const once = snapshot();
    writeSampleHistory(repo, demo, demo.plan.id);
    expect(snapshot()).toBe(once);
  });

  it("leaves a year alone when some budget already covers it", async () => {
    const { repo, demo, writeSampleHistory } = await filled("2026-10");
    repo.startPlanWithLines({ id: "own-2025", name: "Our 2025", startDate: "2025-01-01", endDate: "2025-12-31" }, [{ line: "Groceries", amountCents: 1_000, source: "you" }], "2025-01-01T12:00:00.000Z");
    writeSampleHistory(repo, demo, demo.plan.id);
    expect(repo.listPlans().map((p) => p.id).sort()).toEqual(["demo-2024", "demo-2026", "own-2025"]);
    expect(repo.getBudgetLines("own-2025")).toHaveLength(1);
  });
});

describe("yearly bills inside the history", () => {
  it("writes each yearly payment once, and the water bill is paid for every due month of the history's first year", async () => {
    const { repo, demo, writeYearly } = await filled("2026-10");
    await writeYearly(repo, ACCOUNT_IDS.checking, "2026-10-20", { firstMonth: demo.firstMonth, endMonth: "2026-10" });
    const all = repo.getTransactions();
    expect(new Set(all.map((t) => t.sourceTransactionId)).size).toBe(all.length);
    const dates = (merchant: string) => all.filter((t) => t.merchant === merchant).map((t) => t.date).sort();
    expect(dates("Homestead Renters Mutual")).toEqual(["2025-08-05", "2026-08-05"]);
    expect(dates("Guardian Way Auto Insurance")).toEqual(["2025-03-10", "2026-03-10"]);
    const membership = all.filter((t) => t.sourceCategory === "Memberships").map((t) => t.date).sort();
    expect(membership).toEqual(["2025-05-09", "2026-05-09"]);
    // Quarterly water: every due month before this one, from January of the history's first year. Those
    // first months sit before the history starts on purpose: the app pairs a payment with the earliest due
    // month still open (tests/demo/yearly-water.test.ts), so an unpaid due month before the first payment
    // would take it and push every later one a quarter late.
    const water = all.filter((t) => t.merchant === "Hillside Water Utility").sort((a, b) => a.date.localeCompare(b.date));
    expect(water.map((t) => t.date)).toEqual(["2024-01-12", "2024-04-12", "2024-07-12", "2024-10-12", "2025-01-12", "2025-04-12", "2025-07-12", "2025-10-12", "2026-01-12", "2026-04-12", "2026-07-12"]);
    expect(water.every((t) => t.sourceCategory === "Water")).toBe(true);
    expect(water.at(-1)!.amountCents).toBeLessThan(water[0].amountCents);
    expect(repo.getCategoryMappings().Water).toBe("Water");
    // Nothing else (not one purchase, not one other bill) is dated before the history starts.
    for (const t of all.filter((t) => t.merchant !== "Hillside Water Utility")) expect(t.date >= "2024-11-01", t.sourceTransactionId).toBe(true);
    for (const t of all.filter((t) => t.merchant === "Hillside Water Utility")) expect(t.date >= "2024-01-01", t.sourceTransactionId).toBe(true);
  });

  it("a history that starts midyear gets the water payments from January of its first year", async () => {
    const { repo, demo, writeYearly } = await filled("2026-06");
    await writeYearly(repo, ACCOUNT_IDS.checking, "2026-06-20", { firstMonth: demo.firstMonth, endMonth: "2026-06" });
    const water = repo.getTransactions().filter((t) => t.merchant === "Hillside Water Utility").map((t) => t.date).sort();
    // Due months are 03 06 09 12 here; the history starts 2024-07, so the first year is paid from March.
    expect(water).toEqual(["2024-03-12", "2024-06-12", "2024-09-12", "2024-12-12", "2025-03-12", "2025-06-12", "2025-09-12", "2025-12-12", "2026-03-12"]);
  });
});

describe("the walk-through's finish writes the earlier budgets, and nothing else does", () => {
  async function finish(kind: Kind, withBank: boolean) {
    const f = await fresh(kind);
    const today = localDateIso();
    if (kind === "real") f.repo.upsertAccounts([]);
    if (withBank) f.loadSampleBank(f.repo, buildDemo({ endMonth: today.slice(0, 7), through: today }));
    const settings = await import("../../server/services/settingsService.js");
    settings.setSetupStep("features", "done");
    settings.setSetupStep("household", "done");
    const { setupService } = await import("../../server/services/setupService.js");
    const out = setupService().finishSetup();
    return { ...f, out, setupService, year: Number(today.slice(0, 4)), today };
  }

  it("on a walk-through sample with the sample bank, adds each earlier year once", async () => {
    const f = await finish("walkthrough", true);
    // One budget for each calendar year the 24 months touch (two or three, depending on today's month).
    const first = Number(addMonths(f.today.slice(0, 7), -23).slice(0, 4));
    const years = f.repo.listPlans().map((p) => p.startDate.slice(0, 4)).sort();
    expect(years).toEqual(Array.from({ length: f.year - first + 1 }, (_, i) => String(first + i)));
    expect(f.out.planId).toBe(`plan-${f.year}`);
    // The household's current budget is the one finishing setup made, with no lines of its own.
    expect(f.repo.getBudgetLines(f.out.planId)).toEqual([]);
    expect(f.repo.getBudgetLines(`demo-${f.year - 1}`).length).toBeGreaterThan(10);
    const before = JSON.stringify(f.repo.listPlans());
    f.setupService().finishSetup();
    expect(JSON.stringify(f.repo.listPlans())).toBe(before);
  });

  it("does nothing on a real install, even one holding the sample's rows", async () => {
    const f = await finish("real", true);
    expect(f.repo.listPlans().map((p) => p.id)).toEqual([f.out.planId]);
  });

  it("does nothing on the filled sample", async () => {
    const f = await finish("filled", true);
    expect(f.repo.listPlans().map((p) => p.id)).toEqual([f.out.planId]);
  });

  it("does nothing on a walk-through that never loaded the sample bank", async () => {
    const f = await finish("walkthrough", false);
    expect(f.repo.listPlans().map((p) => p.id)).toEqual([f.out.planId]);
  });

  it("a walk-through has no earlier budgets before its setup finishes", async () => {
    const f = await fresh("walkthrough");
    const today = localDateIso();
    f.loadSampleBank(f.repo, buildDemo({ endMonth: today.slice(0, 7), through: today }));
    expect(f.repo.listPlans()).toEqual([]);
  });
});
