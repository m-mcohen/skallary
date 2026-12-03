// Two budget years that start in the same year: GET /api/spending never picks one on its own.
// It refuses and names both, and ?plan=<name> chooses one, so its figures are that budget's.
import { afterAll, beforeAll, expect, test } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let server: Server;
let baseUrl: string;
let svc: typeof import("../../server/services/spendingService.js");
const NOW = () => new Date(2026, 11, 2, 18, 0);

beforeAll(async () => {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-spending-plans-"));
  const { buildApp } = await import("../../server/app.js");
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  svc = await import("../../server/services/spendingService.js");
  repo.upsertAccounts([{ id: "chk", name: "Everyday Checking", type: "checking", institution: "Test Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }]);
  repo.createPlan({ id: "a-2026", name: "Plan A", startDate: "2026-01-01", endDate: "2026-12-31" });
  repo.createPlan({ id: "b-2026", name: "Plan B", startDate: "2026-01-01", endDate: "2026-12-31" });
  repo.setBudgetLine({ planId: "a-2026", planningCategory: "Groceries", period: null, amountCents: 60000 });
  repo.setBudgetLine({ planId: "b-2026", planningCategory: "Groceries", period: null, amountCents: 80000 });
  repo.upsertTransactions([{ sourceTransactionId: "g1", accountId: "chk", date: "2026-01-10", amountCents: -50000, sourceCategory: "Groceries", merchant: "Shop", isTransfer: false, sourceUpdatedAt: null }]);
  await new Promise<void>((resolve) => { server = buildApp().listen(0, "127.0.0.1", () => resolve()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

test("with two budget years starting in the year, it refuses and names them", () => {
  expect(() => svc.spendingReport({ year: "2026" }, NOW)).toThrow('Two or more budget years start in 2026: "Plan A", "Plan B". Choose one with --plan "<name>".');
});

test("--plan chooses one by name, in any case, and its budget is used", () => {
  const b = svc.spendingReport({ year: "2026", plan: "plan b" }, NOW);
  expect(b.budgetYear).toEqual({ id: "b-2026", name: "Plan B" });
  expect(b.lines.find((l) => l.line === "Groceries")?.budgetCents).toBe(12 * 80000);
  const a = svc.spendingReport({ plan: "Plan A" }, NOW);
  expect(a.lines.find((l) => l.line === "Groceries")?.budgetCents).toBe(12 * 60000);
});

test("an unknown plan name is refused with the year's budget years", () => {
  expect(() => svc.spendingReport({ year: "2026", plan: "Plan C" }, NOW)).toThrow('No budget year named "Plan C" starts in 2026. The ones that do: "Plan A", "Plan B".');
});

test("the route takes ?plan= and passes the refusal on", async () => {
  const refused = await fetch(`${baseUrl}/spending?year=2026`);
  expect(refused.status).toBe(400);
  expect(((await refused.json()) as { error: string }).error).toContain("Two or more budget years start in 2026");
  const chosen = (await (await fetch(`${baseUrl}/spending?year=2026&plan=Plan%20B`)).json()) as { budgetYear: { id: string } };
  expect(chosen.budgetYear.id).toBe("b-2026");
});
