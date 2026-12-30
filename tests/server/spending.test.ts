// GET /api/spending: each spending line this year to date against its budget and last year,
// figured on the server with the Budget screen's own rules. The fixture is invented and has a
// partner's card (left out), a correction (a Dining row filed as Groceries) and a transfer pair
// (left out), so each rule changes the answer.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NodeRepository } from "../../src/data/repo.node.js";
import type { NormalizedTxn } from "../../src/domain/types.js";
import { prepareTransactions } from "../../src/domain/pipeline.js";
import { NO_HEALTH_POT } from "../../src/domain/pots/health-pot.js";
import { withEffectiveInclude } from "../../src/domain/account-filter.js";
import { buildYearView } from "../../src/domain/budget-year.js";
import { DEFAULT_SALARY_ASSUMPTIONS } from "../../src/domain/salary.js";
import { INCLUDE_PARTNER_KEY } from "../../src/domain/household.js";

let server: Server;
let baseUrl: string;
let repo: NodeRepository;
let svc: typeof import("../../server/services/spendingService.js");
const P = "plan-2026";
const NOW = () => new Date(2026, 11, 2, 18, 0);

const txn = (id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null): NormalizedTxn => ({
  sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: "Shop " + id, isTransfer: false, sourceUpdatedAt: null,
});

beforeAll(async () => {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-spending-"));
  const { buildApp } = await import("../../server/app.js");
  const { openRepo } = await import("../../server/db/openDb.js");
  repo = openRepo();
  svc = await import("../../server/services/spendingService.js");
  const account = (id: string, name: string, type: string) => ({ id, name, type, institution: "Test Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" as const });
  repo.upsertAccounts([account("chk", "Everyday Checking", "checking"), account("card-p", "Partner Card", "credit"), account("sav", "Rainy Day Savings", "savings")]);
  repo.setAccountOwner("card-p", "partner");
  repo.setSetting(INCLUDE_PARTNER_KEY, "false");
  repo.createPlan({ id: P, name: "2026", startDate: "2026-01-01", endDate: "2026-12-31" });
  repo.setBudgetLine({ planId: P, planningCategory: "Groceries", period: null, amountCents: 60000 });
  repo.setBudgetLine({ planId: P, planningCategory: "Dining", period: null, amountCents: 20000 });
  repo.upsertTransactions([
    txn("g1", "chk", "2026-01-10", -50000, "Groceries"),
    txn("g2", "chk", "2026-03-15", -70000, "Groceries"),
    txn("g3", "chk", "2026-12-01", -10000, "Groceries"),
    // The partner's own card, while the partner's accounts are left out.
    txn("p1", "card-p", "2026-03-20", -40000, "Groceries"),
    // A Dining row the user filed as Groceries.
    txn("d1", "chk", "2026-02-05", -8000, "Dining"),
    txn("d2", "chk", "2026-02-06", -6000, "Dining"),
    // Money moved to savings, mislabeled Groceries by the bank: the matcher pairs the legs.
    txn("t1", "chk", "2026-04-01", -30000, "Groceries"),
    txn("t2", "sav", "2026-04-01", 30000, null),
    // Last year.
    txn("l1", "chk", "2025-01-12", -45000, "Groceries"),
    txn("l2", "chk", "2025-12-01", -5000, "Groceries"),
    txn("l3", "chk", "2025-12-20", -20000, "Groceries"),
    txn("l4", "chk", "2025-03-03", -9000, "Dining"),
  ]);
  repo.addTransactionAdjustment({ matchKind: "id", sourceTransactionId: "d1", action: "recategorize", toCategory: "Groceries", note: "test" });
  await new Promise<void>((resolve) => { server = buildApp().listen(0, "127.0.0.1", () => resolve()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("the year so far", () => {
  test("Groceries counts the correction and leaves out the partner's card and the transfer", () => {
    const r = svc.spendingReport({}, NOW);
    expect(r.year).toBe("2026");
    expect(r.budgetYear).toEqual({ id: P, name: "2026" });
    expect(r.months).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(r.lastFullMonth).toBe("2026-11");
    expect(r.partMonth).toEqual({ month: "2026-12", throughDay: 2 });
    const groceries = r.lines.find((l) => l.line === "Groceries");
    // 500 + 80 (filed) + 700 + 100 (December so far); not the partner's 400 or the 300 transfer.
    expect(groceries).toEqual({ line: "Groceries", spentCents: 138000, budgetCents: 720000, differenceCents: 582000, lastYearCents: 50000 });
    expect(r.lines.find((l) => l.line === "Dining")).toEqual({ line: "Dining", spentCents: 6000, budgetCents: 240000, differenceCents: 234000, lastYearCents: 9000 });
  });

  test("lines are sorted by spent, largest first, with a totals row", () => {
    const r = svc.spendingReport({}, NOW);
    expect(r.lines.map((l) => l.line)).toEqual(["Groceries", "Dining"]);
    expect(r.totals).toEqual({ spentCents: 144000, budgetCents: 960000, differenceCents: 816000, lastYearCents: 59000 });
  });

  test("every line's spent equals the Year view's months to date, figured from the same rows", () => {
    const r = svc.spendingReport({}, NOW);
    const accounts = withEffectiveInclude(repo.getAccounts(), false);
    const mapping = repo.getCategoryMappings();
    const prepared = prepareTransactions(repo.getTransactions(), { rules: repo.getCategorizationRules(), adjustments: repo.getTransactionAdjustments(), accounts, mapping, health: NO_HEALTH_POT });
    const view = buildYearView({
      prepared, accounts, mapping, lines: repo.getBudgetLines(P), changes: [], bigMonths: [], notes: [], settings: [],
      salary: DEFAULT_SALARY_ASSUMPTIONS, plan: repo.getPlan(P)!, today: "2026-12-02",
    });
    const rows = view.sections.filter((s) => s.id !== "income").flatMap((s) => s.rows);
    for (const line of r.lines) {
      const row = rows.find((x) => x.line === line.line)!;
      const yearView = row.cells.filter((c) => c.state !== "future").reduce((s, c) => s + (c.cents ?? 0), 0);
      expect(line.spentCents, line.line).toBe(yearView);
    }
  });
});

describe("one line", () => {
  test("month by month, matched case-insensitively, with last year's same month", () => {
    const r = svc.spendingReport({ line: "groceries" }, NOW);
    expect(r.detail?.line).toBe("Groceries");
    const months = r.detail!.months;
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ month: "2026-01", spentCents: 50000, budgetCents: 60000, differenceCents: 10000, lastYearCents: 45000, partial: false });
    expect(months[1]).toMatchObject({ month: "2026-02", spentCents: 8000 });
    expect(months[3]).toMatchObject({ month: "2026-04", spentCents: 0 });
    // December so far against last December through the same day.
    expect(months[11]).toEqual({ month: "2026-12", spentCents: 10000, budgetCents: 60000, differenceCents: 50000, lastYearCents: 5000, partial: true });
    expect(r.detail!.totals).toEqual({ line: "Groceries", spentCents: 138000, budgetCents: 720000, differenceCents: 582000, lastYearCents: 50000 });
  });

  test("an unknown line is refused with the closest names", () => {
    expect(() => svc.spendingReport({ line: "Grocery" }, NOW)).toThrow('No spending line named "Grocery" in 2026. The closest: Groceries, Dining.');
  });
});

describe("no budget year", () => {
  test("spending still shows, with no budget", () => {
    const r = svc.spendingReport({ year: "2025" }, NOW);
    expect(r.budgetYear).toBeNull();
    expect(r.months).toHaveLength(12);
    expect(r.partMonth).toBeNull();
    expect(r.lastFullMonth).toBe("2025-12");
    expect(r.lines).toEqual([
      { line: "Groceries", spentCents: 70000, budgetCents: null, differenceCents: null, lastYearCents: 0 },
      { line: "Dining", spentCents: 9000, budgetCents: null, differenceCents: null, lastYearCents: 0 },
    ]);
    expect(r.totals.budgetCents).toBeNull();
  });

  test("a year not started yet, or not a year, is refused", () => {
    expect(() => svc.spendingReport({ year: "2027" }, NOW)).toThrow("2027 has not started yet");
    expect(() => svc.spendingReport({ year: "26" }, NOW)).toThrow("four digits");
  });
});

describe("the route", () => {
  test("answers with the service's figures", async () => {
    const res = await fetch(`${baseUrl}/spending?year=2025&line=GROCERIES`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(JSON.parse(JSON.stringify(svc.spendingReport({ year: "2025", line: "GROCERIES" }))));
  });

  test("passes a refusal on in plain words", async () => {
    const res = await fetch(`${baseUrl}/spending?year=2025&line=Nothing%20like%20it`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toMatch(/^No spending line named "Nothing like it" in 2025\. The closest: /);
  });
});
