import { afterAll, beforeAll, expect, test, vi } from "vitest";
import express, { Router } from "express";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { API_VERSION, STABLE_ROUTES, INTERNAL_READ_ROUTES, registeredRoutes, routeShape, shapeOf, lostFields, type Shape } from "../../server/api/contract.js";
import type { BankFeed } from "../../server/feeds/bankFeed.js";

const shapesFile = new URL("./api-contract.shapes.json", import.meta.url);
const savedLocal = process.env.LOCALAPPDATA;
const realFetch = globalThis.fetch;
const FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=";
let server: Server;
let base: string;
let app: express.Express;
let registry: typeof import("../../server/feeds/registry.js");

function pretendFeed(): BankFeed {
  return {
    id: "pretend", name: "Pretend Bank Feed",
    state: () => ({ linked: true, lastSyncedAt: null, earliestBackfilled: null, lastErrors: [], accessLost: false }),
    link: async () => ({ alreadyLinked: false }), relink: async () => {}, unlink: () => {},
    sync: async () => ({ inserted: 2, updated: 1, accounts: 1, holdings: 0, errors: [], needsReconnect: false, signInNeeded: [], skipped: 0, retiredPending: 0 }),
    autoSyncDue: () => false, resetBackfill: () => {},
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-api-contract-"));
  vi.stubGlobal("fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const address = input instanceof Request ? input.url : String(input);
    if (new URL(address).hostname === "127.0.0.1") return realFetch(input, init);
    if (address.startsWith(FRED)) return new Response("DATE,RATE\n2026-01-08,5.25\n");
    throw new Error(`A test tried to reach ${address}.`);
  });
  const { openRepo } = await import("../../server/db/openDb.js");
  const { sqliteFinanceRepository } = await import("../../server/repositories/sqliteFinanceRepository.js");
  const { buildDemo } = await import("../../demo/household.js");
  const { loadSampleBank } = await import("../../demo/sample-bank.js");
  const demo = buildDemo({ endMonth: "2026-12", through: "2026-12-01" });
  loadSampleBank(sqliteFinanceRepository(), demo);
  const repo = openRepo();
  const settings = await import("../../server/services/settingsService.js");
  settings.setHousehold({ youName: "Alex", partnerName: "Sam" });
  settings.setIncludePartnerAccounts(true);
  settings.setCharityPotStored({ on: true, name: "Giving", kind: "percent", rateBps: 1000, fixedCents: null, fixedFrom: null, counts: { me: true, partner: true, joint: true } });
  settings.setLaunchBrowser({ browser: "default", profile: null });
  settings.setLifestyleGroups([{ id: 1, name: "Food", categories: ["Groceries"] }]);
  settings.setBankGraceDays({ "Invented Bank": 2 });
  settings.setSetupStep("household", "done");
  settings.setTaxProfile({ filingStatus: demo.salary.filingStatus, children: demo.salary.children });
  const { setIncomeSettings } = await import("../../server/services/salarySettingsService.js");
  setIncomeSettings({ currentSalary: demo.salary.current, additionalSalary: null, paySchedule: demo.salary.paySchedule, benefits: demo.salary.benefits });
  repo.startPlanWithLines(demo.plan, demo.budgetLines.map(l => ({ line: l.planningCategory, amountCents: l.amountCents, source: l.source ?? "you" })), "2026-01-01T12:00:00.000Z");
  for (const w of demo.whatIfs) {
    repo.createWhatIf(demo.plan.id, w.whatIf.scenarioId, w.name, "2026-01-01T12:00:00.000Z");
    repo.saveWhatIf(w.whatIf);
  }
  const at = "2026-12-01T12:00:00.000Z";
  repo.upsertTransactions([{ ...demo.transactions[0], sourceTransactionId: "contract-unfiled", payee: "Invented unfiled shop", merchant: "Invented unfiled shop", sourceCategory: null, amountCents: -1234, isTransfer: false }], "csv");
  const t = demo.transactions[0]; const account = demo.accounts[0].account.id;
  const category = demo.budgetLines.find(l => l.planningCategory === "Groceries")!.planningCategory;
  repo.upsertGoal({ id: "contract-goal", name: "New desk", goalType: "savings", targetAmountCents: 25000, targetDate: null, priority: 1, currentAmountCents: 0, plannedMonthlyCents: 1000, notes: "Invented", archivedAt: null });
  repo.replaceGoalAccountLinks("contract-goal", [{ goalId: "contract-goal", accountId: account, mode: "fixed", amountCents: 1000 }]);
  repo.upsertWishlistItem({ id: "seed-wish", name: "Lamp", costCents: 5000, kind: "wish", priority: 1, targetDate: null, planningCategory: null });
  repo.upsertBudgetNote({ id: "contract-note", planId: demo.plan.id, kind: "note", text: "Invented", status: null, monthlyCents: null, createdAt: at });
  repo.upsertSnapshotHistory({ id: "contract-snapshot", planId: demo.plan.id, asOf: "2026-01-01", drawableCents: 10000, burn3moCents: 1000, burn12moCents: 1000, note: null, createdAt: at });
  repo.upsertDataQualityFlag({ id: "contract-flag", planId: demo.plan.id, label: "Invented", detail: null, status: "open", resolution: null, createdAt: at });
  repo.upsertCategorySetting({ planningCategory: category, recurring: false, recurringSource: "user", pinned: false });
  repo.upsertRecurringChoice({ payeeKey: "invented shop", accountId: account, choice: "recurring", cadence: "monthly", label: "Invented shop", createdAt: at });
  repo.setTransactionNote(t.sourceTransactionId, "Invented note", at);
  repo.setMaaserMark({ sourceTransactionId: t.sourceTransactionId, kind: "not_maaser", countedCents: null }, at);
  repo.addCategorizationRule({ priority: 1, payeeContains: "invented shop", action: "categorize", toCategory: category, note: "Invented rule" });
  repo.addCategorizationLog({ createdAt: at, sourceTransactionId: t.sourceTransactionId, label: "Invented shop", fromCategory: "Other", toCategory: category, ruleId: null, adjustmentId: null, recurringPayeeKey: null, recurringAccountId: null, priorRecurringChoice: null, writtenRecurringChoice: null });
  repo.addTransactionAdjustment({ matchKind: "id", sourceTransactionId: t.sourceTransactionId, action: "recategorize", toCategory: category, note: "Invented change" });
  repo.upsertMerchantRename({ sourceName: "Invented old shop", displayName: "Invented shop", createdAt: at });
  repo.addSuggestionDismissal({ id: "contract-dismissal", kind: "same-letters", fromName: "Invented old shop", intoName: "Invented shop", createdAt: at });
  const { writeYearly } = await import("../../demo/write-yearly.js");
  await writeYearly(repo, account, "2026-12-01");
  registry = await import("../../server/feeds/registry.js");
  const { buildApp } = await import("../../server/app.js");
  app = buildApp();
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(async () => {
  registry?.useFeedForTests(null);
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  vi.unstubAllGlobals();
  vi.useRealTimers();
  if (savedLocal === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = savedLocal;
});

async function request(path: string, method = "GET", body?: unknown): Promise<unknown> {
  const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  expect(response.status, `${method} ${path}: ${response.status} ${text}`).toBeGreaterThanOrEqual(200);
  expect(response.status, `${method} ${path}: ${response.status} ${text}`).toBeLessThan(300);
  return text ? JSON.parse(text) : null;
}
const get = (path: string): Promise<any> => request(path);
const planId = async () => encodeURIComponent((await get("/plans"))[0].id);
const scenarioId = async () => encodeURIComponent((await get(`/plans/${await planId()}/scenarios`))[0].id);
const line = async () => encodeURIComponent((await get(`/plans/${await planId()}/budget-lines`))[0].planningCategory);

const PARAM_VALUES: Record<string, () => Promise<string>> = {
  "/plans/:id": async () => `/plans/${await planId()}`,
  ...Object.fromEntries(["budget-lines", "budget-extras", "setup", "scenarios", "what-ifs", "budget-notes", "snapshots", "data-quality-flags"].map(suffix => [`/plans/:planId/${suffix}`, async () => `/plans/${await planId()}/${suffix}`])),
  "/plans/:planId/lines/:line/suggestion": async () => `/plans/${await planId()}/lines/${await line()}/suggestion`,
  "/scenarios/:id": async () => `/scenarios/${await scenarioId()}`,
  "/scenarios/:id/what-if": async () => `/scenarios/${await scenarioId()}/what-if`,
  "/yearly/bills/:id/charges": async () => `/yearly/bills/${(await get("/yearly/bills"))[0].id}/charges`,
};
type WriteRequest = { path: string; body?: unknown };
const WRITE_REQUESTS: Record<string, () => Promise<WriteRequest>> = {
  "POST /categorizations": async () => {
    const t = (await get("/transactions"))[0];
    return { path: "/categorizations", body: { sourceTransactionId: t.sourceTransactionId, label: "Invented shop", fromCategory: t.sourceCategory ?? "", toCategory: "Groceries", rule: null, adjustment: { matchKind: "id", sourceTransactionId: t.sourceTransactionId, action: "recategorize", toCategory: "Groceries", note: "Contract example" } } };
  },
  "POST /settings/maaser-floor": async () => ({ path: "/settings/maaser-floor", body: { floorCents: 10000 } }),
  "POST /bank/sync": async () => { registry.useFeedForTests(pretendFeed()); return { path: "/bank/sync" }; },
  "POST /wishlist": async () => ({ path: "/wishlist", body: { id: "contract-wish", name: "New desk", costCents: 25000, kind: "wish", priority: 1, targetDate: null, planningCategory: null } }),
  "POST /accounts/:id/maaser-pot": async () => ({ path: `/accounts/${encodeURIComponent((await get("/accounts"))[0].id)}/maaser-pot`, body: { on: true } }),
  "POST /plans/:planId/lines/:line/change": async () => ({ path: `/plans/${await planId()}/lines/${await line()}/change`, body: { fromMonth: "2026-12", amountCents: 25000 } }),
  "POST /plans/:planId/what-ifs": async () => ({ path: `/plans/${await planId()}/what-ifs`, body: { id: "contract-what-if", name: "New desk" } }),
  "PUT /scenarios/:id/what-if": async () => ({ path: "/scenarios/contract-what-if/what-if", body: { scenarioId: "contract-what-if", salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] } }),
  "PUT /recurring-choices": async () => ({ path: "/recurring-choices", body: { payeeKey: "invented shop", accountId: (await get("/accounts"))[0].id, choice: "recurring", cadence: "monthly", label: "Invented shop" } }),
  "DELETE /recurring-choices": async () => ({ path: `/recurring-choices?payeeKey=invented%20shop&accountId=${encodeURIComponent((await get("/accounts"))[0].id)}` }),
};

test("the app says which API version it speaks", async () => {
  const body = await get("/instance");
  expect(body.apiVersion).toBe(1);
  expect(API_VERSION).toBe(1);
  expect(typeof body.sample).toBe("boolean");
  expect(typeof body.walkthrough).toBe("boolean");
});
test("routes mounted beside the main router are seen, and routes outside /api are not", () => {
  const small = express(); const a = Router(); const inner = Router(); const b = Router(); const c = Router();
  const h = (_req: express.Request, res: express.Response) => { res.end(); };
  a.get("/one", h); inner.post("/two/:id", h); a.use(inner); b.get("/three", h); c.get("/four", h);
  small.use("/api", a); small.use("/api", b); small.use("/api", a); small.use("/other", c); small.get("/page", h); small.use(c); small.get("/api/direct", h);
  expect(registeredRoutes(small)).toEqual([{ method: "GET", path: "/one" }, { method: "POST", path: "/two/:id" }, { method: "GET", path: "/three" }, { method: "GET", path: "/direct" }]);
});
test("every stable route is answered by the app", () => {
  const actual = registeredRoutes(app);
  for (const r of STABLE_ROUTES) expect(actual.some(a => a.method === r.method && routeShape(a.path) === routeShape(r.path)), `${r.method} ${r.path}`).toBe(true);
});
test("every read route is either promised or listed as internal", () => {
  for (const r of registeredRoutes(app).filter(r => r.method === "GET")) expect([...STABLE_ROUTES, ...INTERNAL_READ_ROUTES].some(a => a.method === r.method && routeShape(a.path) === routeShape(r.path)), r.path).toBe(true);
});
test("every route a command calls is promised", () => {
  const sources = readdirSync("cli").filter(f => f.endsWith(".ts")).map(f => readFileSync(join("cli", f), "utf8")).join("\n");
  const calls = [...sources.matchAll(/call(?:<[^;]*?>)?\(ctx,\s*"(GET|POST|PUT|DELETE)",\s*(root\s*\+\s*)?(["`])(.+?)\3/g)];
  expect(calls.length).toBeGreaterThan(0);
  for (const [, method, root, , expression] of calls) {
    const path = (root ? "/plans/:x" : "") + expression.replace(/\$\{[^}]+\}/g, ":x").split("?")[0];
    expect(STABLE_ROUTES.some(r => r.method === method && routeShape(r.path) === routeShape(path)), `${method} ${path}`).toBe(true);
  }
});
test("the shape rule", () => {
  const value = { a: 1, b: { c: [{ d: "x" }] }, e: [] };
  const promised: Shape = { object: { a: "value", b: { object: { c: { array: { object: { d: "value" } } } } }, e: { array: "empty" } } };
  expect(shapeOf(value)).toEqual(promised);
  expect(lostFields(promised, shapeOf({ a: 1, b: { c: [{}] }, e: [] }))).toEqual(["b.c[].d"]);
  expect(lostFields(promised, shapeOf({ a: 1, b: 2, e: [], extra: true }))).toEqual(["b"]);
  expect(lostFields(promised, shapeOf(value))).toEqual([]);
  expect(lostFields(shapeOf([{ d: 1 }]), shapeOf([]))).toEqual([]);
  expect(lostFields(shapeOf([]), shapeOf([{}]))).toEqual([]);
});
test("no stable route has lost a field", async () => {
  // Extra invented records fill lists the bank loader does not populate.
  const actual: Record<string, Shape> = {};
  for (const r of STABLE_ROUTES) {
    const key = `${r.method} ${r.path}`;
    let path = r.path; let body: unknown;
    if (r.method === "GET") {
      if (path.includes(":")) { expect(PARAM_VALUES[path], `No value to try for ${path}.`).toBeDefined(); path = await PARAM_VALUES[path](); }
      if (["/holidays", "/yearly/occurrences"].includes(path)) path += "?from=2026-01&to=2026-12";
    } else {
      expect(WRITE_REQUESTS[key], `No value to try for ${key}.`).toBeDefined();
      ({ path, body } = await WRITE_REQUESTS[key]());
    }
    actual[key] = shapeOf(await request(path, r.method, body));
  }
  registry.useFeedForTests(null);
  const sorted = Object.fromEntries(Object.entries(actual).sort(([a], [b]) => a.localeCompare(b)));
  if (process.env.UPDATE_API_SHAPES === "1") writeFileSync(shapesFile, JSON.stringify(sorted, null, 2) + "\n");
  else {
    const promised: Record<string, Shape> = JSON.parse(readFileSync(shapesFile, "utf8"));
    expect(Object.keys(sorted).sort()).toEqual(Object.keys(promised).sort());
    for (const [key, shape] of Object.entries(promised)) expect(lostFields(shape, actual[key]), key).toEqual([]);
  }
});
test("nothing in the contract tests reaches the network", async () => {
  await expect(fetch("https://example.test/")).rejects.toThrow("A test tried to reach https://example.test/.");
  expect(await get("/mortgage-rates")).toEqual({ thirtyYear: { ratePct: 5.25, weekOf: "2026-01-08" }, fifteenYear: { ratePct: 5.25, weekOf: "2026-01-08" } });
});
