import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import express, { Router } from "express";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { API_VERSION, STABLE_ROUTES, INTERNAL_READ_ROUTES, registeredRoutes, routeShape, shapeOf, lostFields, promisedShape, type Shape } from "../../server/api/contract.js";
import ts from "typescript";
import { declaredShape, nullableExamples } from "./api-contract.examples.js";
import type { BankFeed } from "../../server/feeds/bankFeed.js";
import type { Account, NormalizedTxn } from "../../src/domain/types.js";
import { STANDARD_PACK_ID } from "../../src/domain/starter-pack.js";

const shapesFile = new URL("./api-contract.shapes.json", import.meta.url);
const savedLocal = process.env.LOCALAPPDATA;
const realFetch = globalThis.fetch;
const FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=";
let fixtureRoot: string;
let server: Server;
let base: string;
let app: express.Express;
let registry: typeof import("../../server/feeds/registry.js");

function pretendFeed(): BankFeed {
  return {
    id: "pretend", name: "Pretend Bank Feed",
    state: () => ({ linked: true, lastSyncedAt: null, earliestBackfilled: null, lastErrors: [{ code: "invented", message: "Invented warning", accountId: "contract-type", connectionId: "pretend", connectionName: "Invented Bank" }], accessLost: false }),
    link: async () => ({ alreadyLinked: false }), relink: async () => {}, unlink: () => {},
    sync: async () => ({ inserted: 2, updated: 1, accounts: 1, holdings: 0, errors: [{ code: "invented", message: "Invented warning", accountId: "contract-type", connectionId: "pretend", connectionName: "Invented Bank" }], needsReconnect: false, signInNeeded: ["Invented Bank"], skipped: 0, retiredPending: 0 }),
    autoSyncDue: () => false, resetBackfill: () => {},
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
  fixtureRoot = mkdtempSync(join(tmpdir(), "skl-api-contract-"));
  process.env.LOCALAPPDATA = fixtureRoot;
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
  // Invented layout choices, so list items and per-group orders have representative entries.
  const layouts = await import("../../server/services/layoutService.js");
  layouts.setPageLayout({ hidden: ["notes"], order: { plan: ["recurring", "budget", "goals"] } });
  layouts.setDashboardLayout({ hidden: ["income"], shownAnyway: ["goals"], sections: ["tiles", "chart"], cards: { tiles: ["burn", "drawable", "held-back", "trailing"] } });
  settings.setTaxProfile({ filingStatus: demo.salary.filingStatus, children: demo.salary.children });
  const { setIncomeSettings } = await import("../../server/services/salarySettingsService.js");
  setIncomeSettings({ currentSalary: demo.salary.current, additionalSalary: null, paySchedule: demo.salary.paySchedule, benefits: demo.salary.benefits });
  repo.startPlanWithLines(demo.plan, demo.budgetLines.map(l => ({ line: l.planningCategory, amountCents: l.amountCents, source: l.source ?? "you" })), "2026-01-01T12:00:00.000Z");
  for (const w of demo.whatIfs) {
    repo.createWhatIf(demo.plan.id, w.whatIf.scenarioId, w.name, "2026-01-01T12:00:00.000Z");
    repo.saveWhatIf(w.whatIf);
  }
  const at = "2026-12-01T12:00:00.000Z";
  repo.upsertAccounts([{ id: "contract-type", name: "Invented checking", type: null, typeSource: "guess", institution: "Invented Bank", currency: "USD", isOwned: true, includeInSpend: true }]);
  repo.changeLineFrom(demo.plan.id, "Groceries", "2027-01", 20000);
  repo.setMonthNote(demo.plan.id, "Groceries", "2026-12", "Invented month note");
  for (const scenario of repo.listScenarios(demo.plan.id)) repo.upsertScenario({ ...scenario,
    expenseDeltas: [{ planningCategory: "Groceries", period: null, deltaCents: 100, fromPeriod: "2026-12" }],
    lineOverrides: [{ planningCategory: "Groceries", amountCents: 20000, cut: false, note: "Invented", baseAmountCents: 19000, updatedAt: at }],
  });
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
  const { yearlyCostsService } = await import("../../server/services/yearlyCostsService.js");
  yearlyCostsService().addBill({ planningCategory: "Groceries", label: "Invented missed annual bill", payeeKey: "invented missed bill", accountId: account, amountCents: 5000, months: ["03"] });
  const { expectedChargesService } = await import("../../server/services/expectedChargesService.js");
  expectedChargesService().add({ label: "Invented expected gym", amountCents: 4500, planningCategory: "Groceries", accountId: null, firstPayment: "2026-12-05" });
  repo.setCategoryMapping("Invented garden", "Groceries");
  repo.upsertTransactions(["2025", "2026"].map(year => ({ ...demo.transactions[0], sourceTransactionId: `contract-garden-${year}`, accountId: account,
    date: `${year}-03-05`, amountCents: -900000, sourceCategory: "Invented garden", merchant: `Invented garden ${year}`, payee: `Invented garden ${year}`, isTransfer: false })), "csv");
  registry = await import("../../server/feeds/registry.js");
  registry.useFeedForTests(pretendFeed());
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
  const route = STABLE_ROUTES.find(r => r.method === method && new RegExp("^" + r.path.replace(/:[^/]+/g, "[^/]+") + "$").test(path.split("?")[0]));
  const key = `${method} ${route?.path}`;
  const documented = guideRoutes().get(key);
  expect(documented, `No API guide row for ${key}`).toBeDefined();
  expect(response.status, `${method} ${path}: ${text}`).toBe(documented!.status);
  return text ? JSON.parse(text) : null;
}
const get = (path: string): Promise<any> => request(path);
const planId = async () => encodeURIComponent((await get("/plans"))[0].id);
const scenarioId = async () => encodeURIComponent((await get(`/plans/${await planId()}/scenarios`))[0].id);
const line = async () => encodeURIComponent("Groceries");

const PARAM_VALUES: Record<string, () => Promise<string>> = {
  "/plans/:id": async () => `/plans/${await planId()}`,
  ...Object.fromEntries(["budget-lines", "budget-extras", "setup", "scenarios", "what-ifs", "budget-notes", "snapshots", "data-quality-flags"].map(suffix => [`/plans/:planId/${suffix}`, async () => `/plans/${await planId()}/${suffix}`])),
  "/plans/:planId/lines/:line/suggestion": async () => `/plans/${await planId()}/lines/${await line()}/suggestion`,
  "/scenarios/:id": async () => `/scenarios/${await scenarioId()}`,
  "/scenarios/:id/what-if": async () => `/scenarios/${await scenarioId()}/what-if`,
  "/yearly/bills/:id/charges": async () => `/yearly/bills/${(await get("/yearly/bills"))[0].id}/charges`,
  "/packs/:id": async () => `/packs/${encodeURIComponent(STANDARD_PACK_ID)}`,
  // Uber alone, so the answer lists Uber Eats as left unfiled and each unfiled entry's shape is promised.
  "/packs/:id/preview": async () => `/packs/${encodeURIComponent(STANDARD_PACK_ID)}/preview?choice=checklist&ruleIds=uber`,
};
type WriteRequest = { path: string; body?: unknown };
const WRITE_REQUESTS: Record<string, () => Promise<WriteRequest>> = {
  "POST /categorizations": async () => {
    const t = (await get("/transactions"))[0];
    return { path: "/categorizations", body: { sourceTransactionId: t.sourceTransactionId, label: "Invented shop", fromCategory: t.sourceCategory ?? "", toCategory: "Groceries", rule: null, adjustment: { matchKind: "id", sourceTransactionId: t.sourceTransactionId, action: "recategorize", toCategory: "Groceries", note: "Contract example" } } };
  },
  // Files the first row of a fresh review list; the list's own row is the invented unfiled one.
  "POST /review/file": async () => { const { batch, rows } = await get("/review"); return { path: "/review/file", body: { batch, numbers: [rows[0].number], category: "Groceries" } }; },
  "POST /settings/maaser-floor": async () => ({ path: "/settings/maaser-floor", body: { floorCents: 10000 } }),
  "POST /bank/sync": async () => { registry.useFeedForTests(pretendFeed()); return { path: "/bank/sync" }; },
  "POST /wishlist": async () => ({ path: "/wishlist", body: { id: "contract-wish", name: "New desk", costCents: 25000, kind: "wish", priority: 1, targetDate: null, planningCategory: null } }),
  "POST /accounts/:id/maaser-pot": async () => ({ path: `/accounts/${encodeURIComponent((await get("/accounts"))[0].id)}/maaser-pot`, body: { on: true } }),
  "POST /plans/:planId/lines/:line/change": async () => ({ path: `/plans/${await planId()}/lines/${await line()}/change`, body: { fromMonth: "2026-12", amountCents: 25000 } }),
  "POST /plans/:planId/what-ifs": async () => ({ path: `/plans/${await planId()}/what-ifs`, body: { id: "contract-what-if", name: "New desk" } }),
  "PUT /scenarios/:id/what-if": async () => ({ path: "/scenarios/contract-what-if/what-if", body: { scenarioId: "contract-what-if", salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] } }),
  "PUT /recurring-choices": async () => ({ path: "/recurring-choices", body: { payeeKey: "invented shop", accountId: (await get("/accounts"))[0].id, choice: "recurring", cadence: "monthly", label: "Invented shop" } }),
  "DELETE /recurring-choices": async () => ({ path: `/recurring-choices?payeeKey=invented%20shop&accountId=${encodeURIComponent((await get("/accounts"))[0].id)}` }),
  // Each layout write saves what is already there, so later reads are unchanged.
  "PUT /settings/page-layout": async () => ({ path: "/settings/page-layout", body: await get("/settings/page-layout") }),
  "PUT /settings/household-features": async () => ({ path: "/settings/household-features", body: await get("/settings/household-features") }),
  "PUT /settings/dashboard-layout": async () => ({ path: "/settings/dashboard-layout", body: await get("/settings/dashboard-layout") }),
  "PUT /settings/first-steps": async () => ({ path: "/settings/first-steps", body: { enabled: true } }),
  "POST /packs/:id/apply": async () => ({ path: `/packs/${encodeURIComponent(STANDARD_PACK_ID)}/apply`, body: { choice: "checklist", ruleIds: ["uber"] } }),
  // The amount and token the Charity line was offered to stop at, as the read answers it.
  "POST /charity-line/stop": async () => { const { stop } = await get("/charity-line"); return { path: "/charity-line/stop", body: { cents: stop.cents, token: stop.token } }; },
  // The HSA: on with one account, then moved to a second, so the first is an earlier account.
  "PUT /pots/hsa": async () => ({ path: "/pots/hsa", body: { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"], accountId: (await hsaAccounts())[0] } }),
  "PUT /pots/hsa/account": async () => ({ path: "/pots/hsa/account", body: { accountId: (await hsaAccounts())[1] } }),
  "PUT /pots/hsa/limits/:year": async () => ({ path: "/pots/hsa/limits/2026", body: { limitCents: 400000 } }),
  "PUT /pots/hsa/marks/:id": async () => ({ path: `/pots/hsa/marks/${encodeURIComponent(await medicalRow())}`, body: { kind: "not_hsa" } }),
  "DELETE /pots/hsa/marks/:id": async () => ({ path: `/pots/hsa/marks/${encodeURIComponent(await medicalRow())}` }),
  "DELETE /pots/hsa/accounts/:id": async () => ({ path: `/pots/hsa/accounts/${encodeURIComponent((await hsaAccounts())[0])}` }),
};
/** Two accounts that can be the HSA's: live accounts, not cards, that are neither the charity pot's nor a savings destination. */
async function hsaAccounts(): Promise<string[]> {
  const stored: Account[] = await get("/accounts/manage");
  const ids = stored.filter(a => a.type !== "credit" && !a.maaserPot && !a.savingsDestination && !a.archived).map(a => a.id).slice(0, 2);
  expect(ids, "two accounts that can be the HSA's").toHaveLength(2);
  return ids;
}
/** A medical payment the HSA counts: a row the ledger can leave out. */
async function medicalRow(): Promise<string> {
  const mapping: Record<string, string> = await get("/category-mappings");
  const rows: NormalizedTxn[] = await get("/transactions");
  const row = rows.find(t => t.amountCents < 0 && t.sourceCategory && (mapping[t.sourceCategory] ?? t.sourceCategory) === "Medical");
  expect(row, "an invented Medical row").toBeDefined();
  return row!.sourceTransactionId;
}

test("the app says which API version it speaks", async () => {
  const body = await get("/instance");
  expect(body.apiVersion).toBe(API_VERSION);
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
function commandRoutes(source: string): { method: string; path: string }[] {
  const file = ts.createSourceFile("command.ts", source, ts.ScriptTarget.Latest, true);
  const routes: { method: string; path: string }[] = [];
  // Named path constants (const X = "/path" or a template) are read from the same file.
  // A name declared twice is ambiguous and fails explicitly.
  const constants = new Map<string, ts.Expression | null>();
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer) || ts.isTemplateExpression(node.initializer))) {
      constants.set(node.name.text, constants.has(node.name.text) ? null : node.initializer);
    }
    ts.forEachChild(node, collect);
  };
  collect(file);
  const isCall = (e: ts.Expression) => (ts.isIdentifier(e) && e.text === "call") || (ts.isPropertyAccessExpression(e) && e.name.text === "call" && e.expression.getText(file) === "tools");
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isCall(node.expression) && node.arguments[0]?.getText(file) === "ctx") {
      const method = node.arguments[1];
      if (!method || !ts.isStringLiteral(method)) throw new Error("Command method is not a literal.");
      const named = (n: ts.Expression): ts.Expression | undefined => {
        if (!ts.isIdentifier(n) || n.text === "root" || !constants.has(n.text)) return undefined;
        const value = constants.get(n.text);
        if (!value) throw new Error(`Ambiguous command path constant: ${n.text}`);
        return value;
      };
      const pathOf = (n: ts.Expression): string => {
        if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
        const constant = named(n);
        if (constant) return pathOf(constant);
        if (ts.isTemplateExpression(n)) return n.head.text + n.templateSpans.map(span => {
          // A conditional query suffix is not a path parameter. Read it through the AST,
          // including nested templates, without executing any command code.
          const e = span.expression;
          const query = ts.isConditionalExpression(e) && (ts.isTemplateExpression(e.whenTrue) ? e.whenTrue.head.text : ts.isStringLiteral(e.whenTrue) ? e.whenTrue.text : "").startsWith("?");
          const inner = named(e);
          return (query ? "" : inner ? pathOf(inner) : ":x") + span.literal.text;
        }).join("");
        if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken && n.left.getText(file) === "root") return "/plans/:x" + pathOf(n.right);
        throw new Error(`Unrecognized command path: ${n.getText(file)}`);
      };
      routes.push({ method: method.text, path: pathOf(node.arguments[2]).split("?")[0] });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return routes;
}
test("every route a command calls is promised", () => {
  const cli = new URL("../../cli/", import.meta.url);
  const calls = readdirSync(cli).filter(f => f.endsWith(".ts")).flatMap(f => commandRoutes(readFileSync(new URL(f, cli), "utf8")));
  expect(calls.length).toBeGreaterThan(0);
  for (const { method, path } of calls) expect(STABLE_ROUTES.some(r => r.method === method && routeShape(r.path) === routeShape(path)), `${method} ${path}`).toBe(true);
});
test("command paths with nested templates are read and unrecognized paths fail explicitly", () => {
  expect(commandRoutes('call(ctx, "GET", `/forecast${q.size ? `?${q}` : ""}`)')).toEqual([{ method: "GET", path: "/forecast" }]);
  expect(() => commandRoutes('call(ctx, "GET", dynamicPath)')).toThrow("Unrecognized command path");
  expect(commandRoutes('const P = "/settings/x"; const base = `/packs/${id}`; tools.call(ctx, "PUT", P, {}); tools.call(ctx, "GET", `${base}/preview?choice=${c}`)'))
    .toEqual([{ method: "PUT", path: "/settings/x" }, { method: "GET", path: "/packs/:x/preview" }]);
  expect(() => commandRoutes('function a() { const P = "/a"; } function b() { const P = "/b"; tools.call(ctx, "GET", P); }')).toThrow("Ambiguous command path constant");
});
test("the layout commands' routes are seen", () => {
  const calls = commandRoutes(readFileSync(new URL("../../cli/layout-verbs.ts", import.meta.url), "utf8")).map(c => `${c.method} ${routeShape(c.path)}`);
  for (const key of ["GET /settings/page-layout", "PUT /settings/dashboard-layout", "PUT /settings/first-steps", "GET /packs/:*/preview", "POST /packs/:*/apply"]) expect(calls, key).toContain(key);
});
test("the shape rule", () => {
  const value = { a: 1, b: { c: [{ d: "x" }] }, e: [] };
  const promised: Shape = { object: { a: "number", b: { object: { c: { array: { object: { d: "string" } } } } }, e: { array: "empty" } } };
  expect(shapeOf(value)).toEqual(promised);
  expect(lostFields(promised, shapeOf({ a: 1, b: { c: [{}] }, e: [] }))).toEqual(["b.c[].d"]);
  expect(lostFields(promised, shapeOf({ a: 1, b: 2, e: [], extra: true }))).toEqual(["b"]);
  expect(lostFields(promised, shapeOf(value))).toEqual([]);
  expect(lostFields(shapeOf([{ d: 1 }]), shapeOf([]))).toEqual([""]);
  expect(lostFields({ array: "number", allowEmpty: true }, shapeOf([]))).toEqual([]);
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
      if (path === "/what-if-check") path += "?name=" + encodeURIComponent((await get(`/plans/${await planId()}/scenarios`)).find((s: { isDefault: boolean }) => !s.isDefault).name);
      if (["/merchant-spending", "/transaction-list"].includes(path)) path += "?year=2026";
      if (["/holidays", "/yearly/occurrences"].includes(path)) path += "?from=2026-01&to=2026-12";
    } else {
      expect(WRITE_REQUESTS[key], `No value to try for ${key}.`).toBeDefined();
      ({ path, body } = await WRITE_REQUESTS[key]());
    }
    const answer = await request(path, r.method, body);
    actual[key] = promisedShape(key, answer);
    if (key === "POST /plans/:planId/what-ifs") expect(answer).toMatchObject({ changes: [], rows: [] });
    // Each object-list from the review has a representative item, except the create
    // answer, which always starts empty and is documented below and in docs/api.md.
    const required: Record<string, string[]> = {
      "GET /bank/status": ["lastErrors", "accountsNeedingType"],
      "GET /plans/:planId/budget-extras": ["changes", "notes"],
      "GET /plans/:planId/scenarios": ["0.expenseDeltas", "0.lineOverrides"],
      "GET /scenarios/:id": ["expenseDeltas", "lineOverrides"],
      "GET /yearly/occurrences": ["notices"], "GET /yearly/proposals": ["raises"],
      "POST /bank/sync": ["summary.errors", "summary.signInNeeded"],
      "POST /plans/:planId/lines/:line/change": ["replaced"],
      "GET /merchant-spending": ["merchants"], "GET /transaction-list": ["rows"],
      "GET /review": ["rows"], "POST /review/file": ["rows"],
      "GET /packs/:id/preview": ["unfiled"], "POST /packs/:id/apply": ["unfiled"],
      "GET /charity-line": ["stop.years"], "POST /charity-line/stop": ["stopped.years"],
    };
    for (const field of required[key] ?? []) {
      const list = field.split(".").reduce<unknown>((value, key) => Reflect.get(value as object, key), answer);
      expect(Array.isArray(list) && list.length > 0, `${key} ${field} needs an invented item`).toBe(true);
    }
  }
  registry.useFeedForTests(null);
  const sorted = Object.fromEntries(Object.entries(actual).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, declaredShape(value, "", key)]));
  if (process.env.UPDATE_API_SHAPES === "1") {
    const previous: Record<string, Shape> = JSON.parse(readFileSync(shapesFile, "utf8"));
    // Updating is explicit, but never quietly erases a breaking change.
    for (const [key, prior] of Object.entries(previous)) {
      const losses = actual[key] === undefined ? ["route removed"] : lostFields(prior, actual[key]);
      expect(losses, `API shape update refused: ${key}`).toEqual([]);
      expect(lostFields(prior, sorted[key]), `API declaration update refused: ${key}`).toEqual([]);
      expect(lostFields(shapeOf(prior), shapeOf(sorted[key])), `API declaration fields lost: ${key}`).toEqual([]);
    }
    writeFileSync(shapesFile, JSON.stringify(sorted, null, 2) + "\n");
  }
  else {
    const promised: Record<string, Shape> = JSON.parse(readFileSync(shapesFile, "utf8"));
    expect(Object.keys(sorted).sort()).toEqual(Object.keys(promised).sort());
    for (const [key, shape] of Object.entries(promised)) expect(lostFields(shape, actual[key]), key).toEqual([]);
  }
});
test("the Charity line's stop is promised as possibly null, as it is once there is nothing to stop", () => {
  const promises: Record<string, Shape> = JSON.parse(readFileSync(shapesFile, "utf8"));
  expect(lostFields(promises["GET /charity-line"], shapeOf({ line: "Charity", stop: null }))).toEqual([]);
});
test("nothing in the contract tests reaches the network", async () => {
  await expect(fetch("https://example.test/")).rejects.toThrow("A test tried to reach https://example.test/.");
  expect(await get("/mortgage-rates")).toEqual({ thirtyYear: { ratePct: 5.25, weekOf: "2026-01-08" }, fifteenYear: { ratePct: 5.25, weekOf: "2026-01-08" } });
});

test("scalar types, structural changes and explicit nullability are protected", () => {
  for (const value of ["text", 7, true, null]) {
    expect(lostFields(shapeOf(value), shapeOf({}))).toEqual([""]);
    for (const other of ["text", 7, true, null].filter(v => typeof v !== typeof value || (v === null) !== (value === null))) {
      expect(lostFields(shapeOf(value), shapeOf(other))).toEqual([""]);
    }
  }
  expect(shapeOf(["x", 7, true, null])).toEqual({ array: { oneOf: ["string", "number", "boolean", "null"] } });
  expect(lostFields({ nullable: "number" }, shapeOf(null))).toEqual([]);
  expect(lostFields({ nullable: "number" }, shapeOf(2))).toEqual([]);
  expect(lostFields({ nullable: "number" }, shapeOf("2"))).toEqual([""]);
});

test("computer paths are excluded and household maps protect values rather than invented keys", () => {
  expect(promisedShape("GET /bank/status", { setupTokenPath: "invented", connected: true })).toEqual({ object: { connected: "boolean" } });
  expect(promisedShape("GET /settings/backups", { folder: "invented", copyFolder: null, copyStatus: { folder: "private/path", day: "2026-12-01", error: "private/path failed" }, error: "private/path failed", count: 2 })).toEqual({ object: { copyStatus: { object: { day: "string" } }, count: "number" } });
  expect(lostFields(promisedShape("GET /category-mappings", {}), shapeOf({ Other: "Groceries" }))).toEqual([]);
  expect(() => promisedShape("GET /category-mappings", { Other: 3 })).toThrow("Map values changed");
  expect(() => promisedShape("GET /settings/bank-grace", { Other: "wrong" })).toThrow("Map values changed");
  expect(lostFields(promisedShape("GET /settings/bank-grace", {}), shapeOf({ Other: "wrong" }))).toEqual([".Other"]);
  // Page and card orders are keyed by the groups and sections a household chose to order.
  const order = promisedShape("GET /settings/page-layout", { hidden: ["notes"], order: { plan: ["budget"] } });
  expect(lostFields(order, promisedShape("GET /settings/page-layout", { hidden: ["notes"], order: {} }))).toEqual([]);
  expect(lostFields(order, promisedShape("GET /settings/page-layout", { hidden: ["notes"], order: { model: ["forecast"] } }))).toEqual([]);
  expect(() => promisedShape("PUT /settings/dashboard-layout", { hidden: [], cards: { tiles: [3] } })).toThrow("Map values changed");
});

// Known Express 5 limit: mount prefixes live inside opaque matcher closures. This walker
// supports routers mounted at /api and unprefixed nested routers. Sub-path mounts such as
// /api/foo or nested /foo must be covered at integration before either lane uses them.

test("sample identity tests follow the shared API version", () => {
  for (const file of ["sample-instance.test.ts", "sample-bank-route.test.ts"]) {
    expect(readFileSync(new URL(file, import.meta.url), "utf8")).not.toMatch(/apiVersion:\s*\d/);
  }
});


test("each documented query argument selects or validates its value", async () => {
  const scenarios = await get(`/plans/${await planId()}/scenarios`);
  const name = scenarios.find((s: { isDefault: boolean }) => !s.isDefault).name;
  expect((await get("/spending?year=2025")).year).toBe("2025");
  expect((await get("/spending?line=Groceries")).detail.line).toBe("Groceries");
  const plan = (await get("/plans"))[0];
  expect((await get(`/spending?plan=${encodeURIComponent(plan.name)}`)).budgetYear.id).toBe(plan.id);
  expect((await get(`/forecast?whatIf=${encodeURIComponent(name)}`)).whatIf.name).toBe(name);
  expect((await get(`/what-if-check?name=${encodeURIComponent(name)}`)).whatIf.name).toBe(name);
  expect((await get("/trailing?months=2")).months).toBe(2);
  for (const [route, query, status] of [
    ["/spending", "year=bad", 400], ["/spending", "line=Invented-missing-line", 404],
    ["/spending", "plan=Invented-missing-plan", 400], ["/forecast", "whatIf=Invented-missing", 404],
    ["/what-if-check", "name=Invented-missing", 404],
    ["/holidays", "from=bad&to=2026-12", 400], ["/holidays", "from=2026-01&to=bad", 400],
    ["/yearly/occurrences", "from=bad&to=2026-12", 400], ["/yearly/occurrences", "from=2026-01&to=bad", 400],
  ] as const) expect((await fetch(base + route + "?" + query)).status, route + query).toBe(status);
  // Both range endpoints must actually restrict the dates returned.
  const holidays = await get("/holidays?from=2026-07&to=2026-07");
  expect(holidays.length).toBeGreaterThan(0);
  expect(holidays.every((h: { start: string; end: string }) => h.start <= "2026-07-31" && h.end >= "2026-07-01")).toBe(true);
  const yearly = await get("/yearly/occurrences?from=2026-03&to=2026-03");
  expect(yearly.occurrences.length).toBeGreaterThan(0);
  expect(yearly.occurrences.every((o: { dueMonth: string }) => o.dueMonth === "2026-03")).toBe(true);
  const accountId = (await get("/accounts"))[0].id;
  const choice = { payeeKey: "contract-query", accountId, choice: "recurring", cadence: "monthly", label: "Invented" };
  for (const amountCents of [100, 200]) await request("/recurring-choices", "PUT", { ...choice, amountCents });
  await request(`/recurring-choices?payeeKey=contract-query&accountId=${encodeURIComponent(accountId)}&amountCents=100`, "DELETE");
  expect((await get("/recurring-choices")).filter((c: { payeeKey: string }) => c.payeeKey === "contract-query").map((c: { amountCents: number }) => c.amountCents)).toEqual([200]);
});

test("the CLI honors --json on all promised app reads and --dry-run on writes", async () => {
  const run = async (...args: string[]) => (await promisify(execFile)(process.execPath, ["--import", "tsx", "cli/finance.ts", ...args, "--port", new URL(base).port], { env: process.env })).stdout;
  const name = (await get(`/plans/${await planId()}/scenarios`)).find((s: { isDefault: boolean }) => !s.isDefault).name;
  for (const [args, path] of [
    [["spending"], "/spending"], [["forecast"], "/forecast"], [["runway"], "/forecast"],
    [["what-if", "check", name], `/what-if-check?name=${encodeURIComponent(name)}`],
  ] as [string[], string][]) expect(JSON.parse(await run(...args, "--json"))).toEqual(await get(path));
  const before = await get("/settings/maaser-floor");
  expect(await run("pot", "floor", "123.45", "--dry-run")).toContain("dry run");
  expect(await get("/settings/maaser-floor")).toEqual(before);
});

test("populated examples satisfy the checked-in promises for previously null fields", () => {
  const promises: Record<string, Shape> = JSON.parse(readFileSync(shapesFile, "utf8"));
  let checked = 0;
  const walk = (shape: Shape, field = "", route = ""): void => {
    if (typeof shape === "string") return;
    if ("nullable" in shape) {
      const value = nullableExamples[`${route} ${field}` in nullableExamples ? `${route} ${field}` : field];
      expect(value, field).toBeDefined();
      expect(lostFields(shape, shapeOf(value)), field).toEqual([]);
      checked++;
    } else if ("object" in shape) for (const [key, value] of Object.entries(shape.object)) walk(value, key, route);
    else if ("array" in shape && shape.array !== "empty") walk(shape.array, field, route);
    else if ("oneOf" in shape) for (const value of shape.oneOf) walk(value, field, route);
  };
  for (const [route, shape] of Object.entries(promises)) walk(shape, "", route);
  expect(checked).toBeGreaterThan(100);
  expect(lostFields(declaredShape(shapeOf([]), "candidateTxnIds"), shapeOf([7]))).toEqual(["[]"]);
});


test("the review routes answer 400 for a request that cannot be right and 409 for a list that no longer holds", async () => {
  const post = (body: unknown) => fetch(base + "/review/file", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  // A fresh invented row with no category, since the shape check above filed the first one.
  const { openRepo } = await import("../../server/db/openDb.js");
  const t = (await get("/transactions"))[0];
  openRepo().upsertTransactions([{ ...t, sourceTransactionId: "contract-review-status", payee: "Invented status shop", merchant: "Invented status shop", sourceCategory: null, amountCents: -4321, isTransfer: false }]);
  const { batch, rows } = await get("/review");
  expect(rows.length).toBeGreaterThan(0);
  expect((await post({ batch, numbers: [rows.length + 1], category: "Groceries" })).status).toBe(400);
  expect((await post({ batch, numbers: [1], category: "Invented missing category" })).status).toBe(400);
  expect((await post({ batch: "invented", numbers: [1], category: "Groceries" })).status).toBe(409);
  const dry = await post({ batch, numbers: [1], category: "Groceries", dryRun: true });
  expect(dry.status).toBe(200);
  const dryAnswer = await dry.json();
  expect(dryAnswer).toMatchObject({ dryRun: true, rows: [{ number: 1, filingId: null }] });
  // A dry run's answer keeps the promised shape: filingId may be null.
  const promises: Record<string, Shape> = JSON.parse(readFileSync(shapesFile, "utf8"));
  expect(lostFields(promises["POST /review/file"], promisedShape("POST /review/file", dryAnswer))).toEqual([]);
  expect((await post({ batch, numbers: [1], category: "Groceries" })).status).toBe(200);
  // The same row again: it has a category now, so the list has changed.
  expect((await post({ batch, numbers: [1], category: "Groceries" })).status).toBe(409);
});

test("salary, loan, forecast and backup answers keep their promised fields when populated", async () => {
  // Refuse any test setup that did not select this suite's invented temporary database.
  expect(process.env.LOCALAPPDATA).toBe(fixtureRoot);
  expect(fixtureRoot.startsWith(join(tmpdir(), "skl-api-contract-"))).toBe(true);
  const promises: Record<string, Shape> = JSON.parse(readFileSync(shapesFile, "utf8"));
  const check = async (route: string, path = route.slice(4)) => expect(lostFields(promises[route], promisedShape(route, await get(path))), route).toEqual([]);
  const { setIncomeSettings } = await import("../../server/services/salarySettingsService.js");
  setIncomeSettings({ currentSalary: { kind: "gross", grossAnnualCents: 10000000, fromPeriod: "2026-01" }, additionalSalary: { kind: "monthly", monthlyCents: 10000, fromPeriod: "2026-01" }, paySchedule: "monthly", paycheck: { federalCents: 100, payrollCents: 100, premiumCents: 100, otherTaxesCents: 100 } });
  await check("GET /settings/salary");
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  const plan = (await get("/plans"))[0];
  const saved = (await get(`/plans/${encodeURIComponent(plan.id)}/what-ifs`)).find((w: { changes: unknown[] }) => w.changes.length > 0);
  const scenario = (await get(`/plans/${encodeURIComponent(plan.id)}/scenarios`)).find((s: { id: string }) => s.id === saved.scenarioId);
  const whatIf = await get(`/scenarios/${encodeURIComponent(scenario.id)}/what-if`);
  const loan = { priceCents: 1000000, downPaymentCents: 100000, annualRate: 0.05, years: 3 };
  repo.saveWhatIf({ ...whatIf, changes: whatIf.changes.map((c: object, index: number) => index === 0 ? { ...c, loan } : c) });
  await check("GET /scenarios/:id/what-if", `/scenarios/${encodeURIComponent(scenario.id)}/what-if`);
  await check("GET /forecast", `/forecast?whatIf=${encodeURIComponent(scenario.name)}`);
  const folder = join(fixtureRoot, "invented-copy");
  mkdirSync(folder);
  repo.setSetting("backup_copy_folder", folder);
  repo.setSetting("backup_copy_status", JSON.stringify({ folder, day: "2026-12-01", error: "Invented copy error " + folder }));
  const status = await get("/settings/backups");
  expect(status.copyStatus).not.toBeNull();
  await check("GET /settings/backups");
});


function guideRoutes(): Map<string, { queries: string[]; status: number }> {
  const declared = new Map<string, { queries: string[]; status: number }>();
  const doc = readFileSync(new URL("../../docs/api.md", import.meta.url), "utf8");
  for (const row of doc.split("\n")) {
    const match = row.match(/^\| `((?:GET|POST|PUT|DELETE) )\/api([^`]*)` \| ([^|]*)\| ([^|]*)\|/);
    if (!match) continue;
    const args = match[3].match(/(?:Optional query:|Required query:|Query:)(.*)/)?.[1] ?? "";
    const status = match[4].trim().match(/^(\d{3})[:,]/)?.[1];
    if (match[1] !== "GET " && !status) throw new Error(`Missing success status: ${row}`);
    declared.set(match[1] + match[2], { queries: [...args.matchAll(/`([^`]+)`/g)].map(m => m[1]).sort(), status: Number(status ?? 200) });
  }
  return declared;
}

test("the guide lists exactly the promised routes, all mounted in the app", () => {
  const keys = [...guideRoutes().keys()].sort();
  expect(keys).toEqual(STABLE_ROUTES.map(r => `${r.method} ${r.path}`).sort());
  const mounted = new Set(registeredRoutes(app).map(r => `${r.method} ${r.path}`));
  for (const key of keys) expect(mounted.has(key), `Guide route is not mounted: ${key}`).toBe(true);
});

test("guide query arguments and route handlers agree in both directions", () => {
  const declared = new Map([...guideRoutes()].map(([key, value]) => [key, value.queries]));
  const actual = new Map<string, string[]>(registeredRoutes(app).filter(r => declared.has(`${r.method} ${r.path}`)).map(r => [`${r.method} ${r.path}`, []]));
  const folder = new URL("../../server/api/", import.meta.url);
  for (const filename of readdirSync(folder).filter(f => f.endsWith(".ts"))) {
    const file = ts.createSourceFile(filename, readFileSync(new URL(filename, folder), "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        const key = node.expression.name.text.toUpperCase() + " " + node.arguments[0].text;
        if (declared.has(key)) {
          const names = new Set<string>();
          const query = (child: ts.Node): void => {
            if (ts.isPropertyAccessExpression(child) && ts.isPropertyAccessExpression(child.expression) && child.expression.name.text === "query") names.add(child.name.text);
            ts.forEachChild(child, query);
          };
          for (const handler of node.arguments.slice(1)) query(handler);
          actual.set(key, [...names].sort());
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  expect([...actual].sort()).toEqual([...declared].sort());
});
