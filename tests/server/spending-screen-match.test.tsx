// @vitest-environment jsdom
// GET /api/spending agrees with the Budget screen: the screen's own data path (useBudgetData with
// its real reads, against a running server) feeds the Year view, and its figures for each line
// equal the route's. Invented data: a partner's card, a correction, a transfer pair, a budget
// change from June and a big month, so every input the screen reads has to arrive the same way.
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NormalizedTxn } from "../../src/domain/types.js";
import { INCLUDE_PARTNER_KEY } from "../../src/domain/household.js";
import { buildYearView } from "../../src/domain/budget-year.js";
import { lineBudget } from "../../src/domain/budget-income.js";
import { localDateIso } from "../../src/domain/period.js";
import { defaultBudgetDataLayer, useBudgetData } from "../../src/ui/budget/useBudgetData.js";
import type { SpendingReport } from "../../src/domain/spending-report.js";

let server: Server;
let origin: string;
const P = "plan-2026";
const realFetch = globalThis.fetch;

const txn = (id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null): NormalizedTxn => ({
  sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: "Shop " + id, isTransfer: false, sourceUpdatedAt: null,
});

beforeAll(async () => {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-spending-screen-"));
  const { buildApp } = await import("../../server/app.js");
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  const account = (id: string, name: string, type: string) => ({ id, name, type, institution: "Test Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" as const });
  repo.upsertAccounts([account("chk", "Everyday Checking", "checking"), account("card-p", "Partner Card", "credit"), account("sav", "Rainy Day Savings", "savings")]);
  repo.setAccountOwner("card-p", "partner");
  repo.setSetting(INCLUDE_PARTNER_KEY, "false");
  repo.createPlan({ id: P, name: "2026", startDate: "2026-01-01", endDate: "2026-12-31" });
  repo.setBudgetLine({ planId: P, planningCategory: "Groceries", period: null, amountCents: 60000 });
  repo.setBudgetLine({ planId: P, planningCategory: "Dining", period: null, amountCents: 20000 });
  repo.changeLineFrom(P, "Groceries", "2026-06", 65000);
  repo.addBigMonth({ planId: P, planningCategory: "Dining", month: "2026-03", label: "Birthday dinner", amountCents: 15000 });
  repo.upsertTransactions([
    txn("g1", "chk", "2026-01-10", -50000, "Groceries"),
    txn("g2", "chk", "2026-03-15", -70000, "Groceries"),
    txn("g3", "chk", "2026-07-01", -10000, "Groceries"),
    txn("p1", "card-p", "2026-03-20", -40000, "Groceries"),
    txn("d1", "chk", "2026-02-05", -8000, "Dining"),
    txn("d2", "chk", "2026-02-06", -6000, "Dining"),
    txn("t1", "chk", "2026-04-01", -30000, "Groceries"),
    txn("t2", "sav", "2026-04-01", 30000, null),
    txn("l1", "chk", "2025-01-12", -45000, "Groceries"),
  ]);
  repo.addTransactionAdjustment({ matchKind: "id", sourceTransactionId: "d1", action: "recategorize", toCategory: "Groceries", note: "test" });
  await new Promise<void>((resolve) => { server = buildApp().listen(0, "127.0.0.1", () => resolve()); });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The screen fetches "/api/..." from its own page; here that page is the test server.
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => realFetch(url.startsWith("/") ? origin + url : url, init));
});
afterAll(() => {
  vi.unstubAllGlobals();
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

test("each line's months to date match the Year view built from the screen's own reads", async () => {
  const today = localDateIso();
  const { result } = renderHook(() => useBudgetData(P, defaultBudgetDataLayer));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  const data = result.current.data!;
  const view = buildYearView({ ...data, today });
  const rows = view.sections.filter((s) => s.id !== "income").flatMap((s) => s.rows);

  for (const line of ["Groceries", "Dining"]) {
    const res = await realFetch(`${origin}/api/spending?year=2026&line=${encodeURIComponent(line)}`);
    const report = (await res.json()) as SpendingReport;
    const row = rows.find((r) => r.line === line)!;
    const screenSpent = row.cells.filter((c) => c.state !== "future").map((c) => ({ month: c.month, cents: c.cents ?? 0 }));
    expect(report.detail!.months.map((m) => ({ month: m.month, cents: m.spentCents })), line).toEqual(screenSpent);
    expect(report.detail!.months.map((m) => m.budgetCents), line).toEqual(report.detail!.months.map((m) => lineBudget(data, line, "spending", m.month).cents));
    expect(report.lines.find((l) => l.line === line)?.spentCents).toBe(screenSpent.reduce((s, c) => s + c.cents, 0));
  }
  // The figures the rules decide: the correction counts, the partner's card and the transfer do not.
  const report = (await (await realFetch(`${origin}/api/spending?year=2026`)).json()) as SpendingReport;
  expect(report.lines.find((l) => l.line === "Groceries")?.spentCents).toBe(138000);
  // The June change and the March big month reach the budget: 5 x 600 + 7 x 650; 12 x 200 + 150.
  if (report.months.length === 12) {
    expect(report.lines.find((l) => l.line === "Groceries")?.budgetCents).toBe(5 * 60000 + 7 * 65000);
    expect(report.lines.find((l) => l.line === "Dining")?.budgetCents).toBe(12 * 20000 + 15000);
  }
});
