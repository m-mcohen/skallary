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
afterEach(() => { process.env.LOCALAPPDATA = savedLocal; vi.useRealTimers(); });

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
  it("writes each yearly payment once, and only inside the history", async () => {
    const { repo, demo, writeYearly } = await filled("2026-10");
    await writeYearly(repo, ACCOUNT_IDS.checking, "2026-10-20", { firstMonth: demo.firstMonth, endMonth: "2026-10" });
    const all = repo.getTransactions();
    expect(new Set(all.map((t) => t.sourceTransactionId)).size).toBe(all.length);
    const dates = (merchant: string) => all.filter((t) => t.merchant === merchant).map((t) => t.date).sort();
    expect(dates("Homestead Renters Mutual")).toEqual(["2025-08-05", "2026-08-05"]);
    expect(dates("Guardian Way Auto Insurance")).toEqual(["2025-03-10", "2026-03-10"]);
    const membership = all.filter((t) => t.sourceCategory === "Memberships").map((t) => t.date).sort();
    expect(membership).toEqual(["2025-05-09", "2026-05-09"]);
    // Quarterly water: the due months before this one, none before the history began.
    const water = all.filter((t) => t.merchant === "Hillside Water Utility").sort((a, b) => a.date.localeCompare(b.date));
    expect(water.map((t) => t.date)).toEqual(["2025-01-12", "2025-04-12", "2025-07-12", "2025-10-12", "2026-01-12", "2026-04-12", "2026-07-12"]);
    expect(water.every((t) => t.sourceCategory === "Water")).toBe(true);
    expect(water.at(-1)!.amountCents).toBeLessThan(water[0].amountCents);
    expect(repo.getCategoryMappings().Water).toBe("Water");
    // Nothing at all is dated before the history starts.
    for (const t of all) expect(t.date >= "2024-11-01", t.sourceTransactionId).toBe(true);
  });

  it("a history that starts midyear gets only the payments after it starts", async () => {
    const { repo, demo, writeYearly } = await filled("2026-06");
    await writeYearly(repo, ACCOUNT_IDS.checking, "2026-06-20", { firstMonth: demo.firstMonth, endMonth: "2026-06" });
    const water = repo.getTransactions().filter((t) => t.merchant === "Hillside Water Utility").map((t) => t.date).sort();
    // Due months are 03 06 09 12 here; the history starts 2024-07, so the first is 2024-09.
    expect(water).toEqual(["2024-09-12", "2024-12-12", "2025-03-12", "2025-06-12", "2025-09-12", "2025-12-12", "2026-03-12"]);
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

  // The due months of the quarterly water bill shown as paid are this year's before this month: three by
  // October, none yet in January (a bill counts from the year it was added).
  it.each([
    ["2026-10-20", ["2026-01", "2026-04", "2026-07"]],
    ["2027-01-15", []],
  ])("on a walk-through sample with the sample bank, writes the filled sample's yearly bills and payments, budgeted once (%s)", async (day, shownPaid) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T12:00:00`) });
    const f = await finish("walkthrough", true);
    const now = f.today.slice(0, 7);
    const { yearlyCostsService } = await import("../../server/services/yearlyCostsService.js");
    const [y, m, d] = f.today.split("-").map(Number);
    const service = yearlyCostsService(() => new Date(y, m - 1, d, 12));
    // Recurring, Yearly lists the same two bills and the holiday raise as the filled sample.
    expect(service.listBills().map((b) => b.label).sort()).toEqual(["Car insurance", "Water and sewer"]);
    expect(service.listRaises().map((r) => r.label)).toEqual(["Thanksgiving gifts"]);
    // Water has payments, and nothing is dated before the history starts.
    const all = f.repo.getTransactions();
    const water = new Map(all.filter((t) => t.merchant === "Hillside Water Utility").map((t) => [t.sourceTransactionId, t.date.slice(0, 7)]));
    expect(water.size).toBeGreaterThan(5);
    expect(new Set(all.map((t) => t.date.slice(0, 7))).size).toBe(24);
    for (const t of all) expect(t.date >= `${addMonths(now, -23)}-01`, t.sourceTransactionId).toBe(true);
    // Each payment pairs with its own due month, and no question is raised about one the sample wrote.
    const waterId = service.listBills().find((b) => b.label === "Water and sewer")!.id;
    const mine = service.householdProjection().occurrences.filter((o) => o.billId === waterId);
    const paidMonths = new Set(water.values());
    const earlier = mine.filter((o) => o.dueMonth < now && paidMonths.has(o.dueMonth));
    expect(earlier.map((o) => o.dueMonth).sort()).toEqual(shownPaid);
    // Every water payment the sample wrote pairs with a due month, the earlier years' ones included.
    const matched = new Set(service.householdProjection().yearlyTxnIds);
    expect([...water.keys()].filter((id) => !matched.has(id))).toEqual([]);
    for (const o of earlier) {
      expect(o.matchedTxnIds.map((id) => water.get(id)), o.dueMonth).toEqual([o.dueMonth]);
      expect(o.status, o.dueMonth).toBe("landed");
    }
    expect(mine.filter((o) => o.status === "ask" || o.status === "late" || o.status === "part-paid").map((o) => o.dueMonth)).toEqual([]);
    // Budgeted once: the current budget is still empty, so nothing is reserved out of it, and Set up budget
    // leaves the bills' payments out of the Water and Auto Insurance suggestions.
    const { yearlyCostsRepository } = await import("../../server/repositories/yearlyCostsRepository.js");
    expect(yearlyCostsRepository().listShares(f.out.planId)).toEqual([]);
    const suggested = Object.fromEntries(f.setupService(() => new Date(y, m - 1, d, 12)).suggestions(f.out.planId).map((s) => [s.planningCategory, s.amountCents]));
    expect(suggested.Water ?? 0).toBe(0);
    expect(suggested["Auto Insurance"] ?? 0).toBe(0);
    // A second finish writes nothing more.
    const count = f.repo.getTransactions().length;
    f.setupService().finishSetup();
    expect(service.listBills()).toHaveLength(2);
    expect(service.listRaises()).toHaveLength(1);
    expect(f.repo.getTransactions()).toHaveLength(count);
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
