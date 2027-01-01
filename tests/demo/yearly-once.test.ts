import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_IDS, buildDemo } from "../../demo/household.js";
import { SAMPLE_BUDGET } from "../../demo/sample-budget.js";

// The sample's yearly bills are budgeted once: the budget line holds the bill's monthly share, and the
// app reserves that share out of the line, so Budget and Forecast show the ordinary part plus the bill.
const savedLocal = process.env.LOCALAPPDATA;
afterEach(() => { process.env.LOCALAPPDATA = savedLocal; vi.useRealTimers(); });

async function built(today: string) {
  // The sample is built "today", so every service it goes through must read that day too.
  const [year, month, day] = today.split("-").map(Number);
  const now = () => new Date(year, month - 1, day, 12);
  vi.useFakeTimers({ toFake: ["Date"], now: now() });
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "sample-once-"));
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  const { loadSampleBank } = await import("../../demo/sample-bank.js");
  const { writeYearly } = await import("../../demo/write-yearly.js");
  const demo = buildDemo({ endMonth: today.slice(0, 7), through: today });
  loadSampleBank(repo, demo);
  repo.startPlanWithLines(demo.plan, demo.budgetLines.map((l) => ({ line: l.planningCategory, amountCents: l.amountCents, source: "you" as const })), `${demo.plan.startDate}T12:00:00.000Z`);
  await writeYearly(repo, ACCOUNT_IDS.checking, today, { firstMonth: demo.firstMonth, endMonth: today.slice(0, 7) });
  const read = await import("../../server/services/readService.js");
  const { yearlyCostsRepository } = await import("../../server/repositories/yearlyCostsRepository.js");
  const { yearlyCostsService } = await import("../../server/services/yearlyCostsService.js");
  const { forecastReport } = await import("../../server/services/answersService.js");
  return { repo, demo, read, shares: yearlyCostsRepository(), bills: yearlyCostsService(now).listBills(), forecast: () => forecastReport({}, now) };
}

// October, and January, when the current budget has only just begun.
describe.each(["2026-10-20", "2027-01-15"])("yearly bills in the sample built on %s are budgeted once", (today) => {
  it("reserves each bill's monthly share out of its budget line", async () => {
    const { demo, read, shares, bills } = await built(today);
    const mine = shares.listShares(demo.plan.id);
    expect(mine).toHaveLength(2);
    for (const bill of bills) {
      const share = mine.find((s) => s.billId === bill.id)!;
      const line = SAMPLE_BUDGET.find(([name]) => name === bill.planningCategory)![1];
      expect(share, bill.label).toMatchObject({ planningCategory: bill.planningCategory, cents: line, yearlyCents: (bill.amountCents ?? 0) * bill.months.length });
    }
    // What Budget shows as the ordinary monthly amount is the line less the bills' share: nothing is left for Water.
    const ordinary = (name: string) => read.getBudgetLines(demo.plan.id).find((l) => l.planningCategory === name)!.amountCents;
    expect(ordinary("Water")).toBe(0);
    expect(ordinary("Auto Insurance")).toBe(0);
    // A year of Water: ordinary months plus the four bills equals twelve times the sample's monthly Water amount, not twice that.
    const water = bills.find((b) => b.planningCategory === "Water")!;
    expect(12 * ordinary("Water") + (water.amountCents ?? 0) * water.months.length).toBe(12 * SAMPLE_BUDGET.find(([n]) => n === "Water")![1]);
  });

  it("Forecast counts the bills' share once, in its months' costs", async () => {
    const { demo, forecast, shares } = await built(today);
    const withReserve = forecast().months;
    // Without the reserve, the line would count in full beside the bills' own months.
    for (const s of shares.listShares(demo.plan.id)) shares.setShares(s.billId, []);
    const without = forecast().months;
    expect(withReserve).toHaveLength(without.length);
    const reserved = SAMPLE_BUDGET.filter(([n]) => n === "Water" || n === "Auto Insurance").reduce((sum, [, c]) => sum + c, 0);
    withReserve.forEach((m, i) => expect(without[i].costCents - m.costCents, m.period).toBe(reserved));
    // And the bills themselves are still in the forecast: some month costs more than the ordinary months around it.
    const costs = withReserve.map((m) => m.costCents);
    expect(Math.max(...costs)).toBeGreaterThan(Math.min(...costs));
  });
});
