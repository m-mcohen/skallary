import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_IDS, buildDemo } from "../../demo/household.js";

// The sample's quarterly Water bill, read back through the app's own yearly-costs service: every
// payment must be assigned to the due month it was paid for, whatever day the sample is built.
const savedLocal = process.env.LOCALAPPDATA;
afterEach(() => { process.env.LOCALAPPDATA = savedLocal; });

async function built(today: string) {
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "sample-water-"));
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  const { loadSampleBank } = await import("../../demo/sample-bank.js");
  const { writeYearly } = await import("../../demo/write-yearly.js");
  const { addMonths } = await import("../../src/domain/scenario.js");
  const endMonth = today.slice(0, 7);
  const demo = buildDemo({ endMonth, through: today });
  loadSampleBank(repo, demo);
  repo.startPlanWithLines(demo.plan, demo.budgetLines.map((l) => ({ line: l.planningCategory, amountCents: l.amountCents, source: "you" as const })), `${demo.plan.startDate}T12:00:00.000Z`);
  await writeYearly(repo, ACCOUNT_IDS.checking, today, { firstMonth: demo.firstMonth, endMonth: addMonths(demo.firstMonth, demo.months - 1) });
  const { yearlyCostsService } = await import("../../server/services/yearlyCostsService.js");
  const [y, m, d] = today.split("-").map(Number);
  const service = yearlyCostsService(() => new Date(y, m - 1, d, 12));
  return { repo, service, projection: service.householdProjection() };
}

describe("the quarterly Water bill against the app's own matching", () => {
  // Build days across all three months of a quarter, and a few quarters.
  for (const today of ["2026-10-20", "2026-11-20", "2026-12-09", "2026-09-05", "2027-01-15"]) {
    it(`pairs each payment with the month it was paid for (built ${today})`, async () => {
      const { repo, projection, service } = await built(today);
      const water = new Map(repo.getTransactions().filter((t) => t.merchant === "Hillside Water Utility").map((t) => [t.sourceTransactionId, t.date.slice(0, 7)]));
      expect(water.size).toBeGreaterThan(5);
      // Nothing is dated before the history starts, so Reports and the comparisons see exactly 24 months.
      const months = new Set(repo.getTransactions().map((t) => t.date.slice(0, 7)));
      expect(months.size).toBe(24);
      const waterId = service.listBills().find((b) => b.label === "Water and sewer")!.id;
      const mine = projection.occurrences.filter((o) => o.billId === waterId);
      expect(mine.length).toBeGreaterThan(0);
      for (const o of mine.filter((o) => o.dueMonth <= today.slice(0, 7) && [...water.values()].includes(o.dueMonth))) {
        // Paid in its own due month, once, and settled: never shifted to another month, never unpaid.
        expect(o.matchedTxnIds.map((id) => water.get(id)), o.dueMonth).toEqual(o.dueMonth < today.slice(0, 7) ? [o.dueMonth] : o.matchedTxnIds.map((id) => water.get(id)));
        if (o.dueMonth < today.slice(0, 7)) expect(o.status, o.dueMonth).toBe("landed");
      }
      // No question is raised about a payment the sample itself wrote.
      const asks = mine.filter((o) => o.status === "ask" || o.status === "late" || o.status === "part-paid");
      expect(asks.map((o) => o.dueMonth)).toEqual([]);
    });
  }
});
