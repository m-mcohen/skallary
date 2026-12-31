// The line each change leaves, through the real app. Every test has its own database of invented data.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { lineText } from "../../src/domain/history.js";
import type { Goal } from "../../src/domain/plan-types.js";
import type { NormalizedTxn } from "../../src/domain/types.js";

const savedLocal = process.env.LOCALAPPDATA;
const P = "plan-2027";
let repo: import("../../src/data/repo.node.js").NodeRepository;
let store: ReturnType<typeof import("../../src/data/history.store.js").historyStore>;
let server: Server;
let base: string;

const txn = (id: string, merchant: string, sourceCategory: string | null, date = "2027-01-05", amountCents = -2500): NormalizedTxn =>
  ({ sourceTransactionId: id, accountId: "checking", date, amountCents, sourceCategory, merchant, payee: merchant, isTransfer: false, sourceUpdatedAt: null });
const trip: Goal = { id: "trip", name: "Trip", goalType: "savings", targetAmountCents: 300000, targetDate: null, priority: 1,
  currentAmountCents: 0, plannedMonthlyCents: 10000, notes: "", archivedAt: null, ongoingMonthlyCents: 12000 };

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
  if (savedLocal === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = savedLocal;
});

beforeEach(async () => {
  vi.setSystemTime(new Date("2027-01-15T12:00:00.000Z"));
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-history-actions-"));
  repo = (await import("../../server/db/openDb.js")).openRepo();
  store = (await import("../../src/data/history.store.js")).historyStore(repo.connection());
  repo.createPlan({ id: P, name: "2027", startDate: "2027-01-01", endDate: "2027-12-31" });
  for (const [planningCategory, amountCents] of [["Groceries", 60000], ["Gifts", 5000], ["Charity", 10000]] as const) {
    repo.setBudgetLine({ planId: P, planningCategory, period: null, amountCents, source: "you" });
  }
  for (const name of ["Groceries", "Shopping"]) repo.setCategoryMapping(name, name);
  repo.upsertAccounts([{ id: "checking", name: "Invented checking", type: "checking", institution: "Invented Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }]);
  repo.upsertTransactions([txn("corner", "Corner Market", "Shopping")], "csv");
  const { buildApp } = await import("../../server/app.js");
  const app = buildApp();
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function request(method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await response.text();
  expect(response.ok, `${method} ${path}: ${response.status} ${answer}`).toBe(true);
  return answer ? JSON.parse(answer) : null;
}
const lines = () => store.list({}).lines.reverse();
/** The new lines a request leaves, as they are shown. */
async function send(method: string, path: string, body?: unknown): Promise<string[]> {
  const last = lines().at(-1)?.id ?? 0;
  await request(method, path, body);
  return lines().filter((l) => l.id > last).map(lineText);
}
const verbs = () => lines().map((l) => l.verb);

const change = (line: string, amountCents: number, fromMonth: string | null = null) =>
  send("POST", `/plans/${P}/lines/${line}/change`, { fromMonth, amountCents });

describe("budget amounts", () => {
  test("every month", async () => {
    expect(await change("Groceries", 65000)).toEqual(["Changed the Groceries budget: $600 to $650"]);
    expect(lines()[0]).toMatchObject({ kind: "budget", verb: "changed", thingId: `${P}:Groceries:`, who: "app" });
  });

  test("from a month", async () => {
    expect(await change("Groceries", 65000, "2027-03")).toEqual(["Changed the Groceries budget from March 2027: $600 to $650"]);
    expect(lines()[0].thingId).toBe(`${P}:Groceries:2027-03`);
  });

  test("cents show only when there are any", async () => {
    expect(await change("Groceries", 65050)).toEqual(["Changed the Groceries budget: $600 to $650.50"]);
  });

  test("a budget's name is added when there is more than one", async () => {
    repo.createPlan({ id: "plan-2028", name: "2028", startDate: "2028-01-01", endDate: "2028-12-31" });
    expect(await change("Groceries", 65000)).toEqual(["Changed the Groceries budget (2027): $600 to $650"]);
  });

  test("back to the suggested amount", async () => {
    // A year of $600 months, so $600 is what is suggested.
    repo.upsertTransactions(Array.from({ length: 12 }, (_, i) => txn(`m${i}`, "Corner Market", "Groceries", `2026-${String(i + 1).padStart(2, "0")}-10`, -60000)), "csv");
    await change("Groceries", 65000);
    expect(await send("POST", `/plans/${P}/lines/Groceries/reset`)).toEqual(["Put the Groceries budget back to the suggested amount: $650 to $600"]);
    expect(verbs()).toEqual(["changed", "did"]);
  });

  test("the older budget routes", async () => {
    expect(await send("POST", "/budget-lines", { planId: P, planningCategory: "Groceries", period: null, amountCents: 65000 }))
      .toEqual(["Changed the Groceries budget: $600 to $650"]);
    expect(await send("DELETE", `/budget-lines?planId=${P}&planningCategory=Gifts`)).toEqual(["Changed the Gifts budget: was $50"]);
    repo.upsertTransactions(["10", "11", "12"].map((m) => txn(`g${m}`, "Corner Market", "Groceries", `2026-${m}-10`, -70000)), "csv");
    repo.setBudgetLine({ planId: P, planningCategory: "Groceries", period: null, amountCents: 60000, source: "suggested" });
    expect(await send("POST", `/plans/${P}/seed-budget`, { windowMonths: 3 })).toContain("Changed the Groceries budget: $600 to $700");
  });

  test("set up budget leaves one line per amount that moved", async () => {
    const picks = [{ line: "Groceries", amountCents: 65000 }, { line: "Gifts", amountCents: 5000 }, { line: "Gym", amountCents: 6000 }];
    expect(await send("POST", `/plans/${P}/apply-setup`, { lines: picks }))
      .toEqual(["Changed the Groceries budget: $600 to $650", "Changed the Gym budget: $60"]);
  });

  test("stopping the Charity line, one line per budget", async () => {
    const offered = async () => { const { stop } = await request("GET", "/charity-line"); return { cents: stop.cents, token: stop.token }; };
    expect(await send("POST", "/charity-line/stop", await offered())).toEqual(["Stopped planning a monthly amount for Charity: $100 to $0"]);
    expect(verbs()).toEqual(["did"]);
    repo.createPlan({ id: "plan-2028", name: "2028", startDate: "2028-01-01", endDate: "2028-12-31" });
    repo.setBudgetLine({ planId: P, planningCategory: "Charity", period: null, amountCents: 10000, source: "you" });
    repo.setBudgetLine({ planId: "plan-2028", planningCategory: "Charity", period: null, amountCents: 20000, source: "you" });
    expect(await send("POST", "/charity-line/stop", await offered())).toEqual([
      "Stopped planning a monthly amount for Charity (2027): $100 to $0",
      "Stopped planning a monthly amount for Charity (2028): $200 to $0",
    ]);
  });
});

describe("new budgets, big months and notes", () => {
  test("a new budget", async () => {
    repo.connection().prepare("DELETE FROM plans").run();
    expect(await send("POST", "/plans", { id: P, name: "2027", startDate: "2027-01-01", endDate: "2027-12-31" })).toEqual([`Added the budget "2027"`]);
    expect(await send("POST", "/plans/next-year", { fromPlanId: P, lines: [{ line: "Groceries", amountCents: 70000 }] })).toEqual([`Added the budget "2028"`]);
    expect(lines().at(-1)).toMatchObject({ kind: "budget", verb: "added", thingId: "plan-2028" });
  });

  test("finishing setup adds a line only when it makes the budget", async () => {
    const settings = await import("../../server/services/settingsService.js");
    settings.setSetupStep("features", "done");
    settings.setSetupStep("household", "done");
    expect(await send("POST", "/setup/finish")).toEqual([]);
    vi.setSystemTime(new Date("2028-01-15T12:00:00.000Z"));
    expect(await send("POST", "/setup/finish")).toEqual([`Added the budget "2028"`]);
  });

  test("a big month added, changed and deleted", async () => {
    const big = { planningCategory: "Gifts", month: "2027-12", label: "Holiday gifts", amountCents: 40000 };
    expect(await send("POST", `/plans/${P}/big-months`, big)).toEqual([`Added the big month "Holiday gifts": $400`]);
    const { id } = repo.listBigMonths(P)[0];
    expect(await send("PUT", `/big-months/${id}`, { ...big, amountCents: 45000 })).toEqual([`Changed the big month "Holiday gifts": $400 to $450`]);
    vi.setSystemTime(new Date("2027-01-15T13:00:00.000Z"));
    expect(await send("PUT", `/big-months/${id}`, { ...big, amountCents: 45000, label: "Gifts" })).toEqual([`Changed the big month "Gifts"`]);
    expect(await send("DELETE", `/big-months/${id}`)).toEqual([`Deleted the big month "Gifts": was $450`]);
  });

  test("a month note, never its text", async () => {
    const note = { planningCategory: "Gifts", month: "2027-12", note: "Invented private words" };
    expect(await send("PUT", `/plans/${P}/month-notes`, note)).toEqual(["Changed the note on Gifts for December 2027"]);
    expect(await send("PUT", `/plans/${P}/month-notes`, note)).toEqual([]);
    expect(JSON.stringify(repo.connection().prepare("SELECT * FROM history").all())).not.toContain("private words");
  });
});

const filing = (fromCategory: string, toCategory: string) => ({
  sourceTransactionId: "corner", label: "Corner Market", fromCategory, toCategory, rule: null,
  adjustment: { matchKind: "id", sourceTransactionId: "corner", action: "recategorize", toCategory, note: "Set from Transactions" },
});

describe("filing", () => {
  test("filing, and filing from blank or to the same category", async () => {
    expect(await send("POST", "/categorizations", filing("Shopping", "Groceries"))).toEqual(["Filed Corner Market: Shopping to Groceries"]);
    expect(lines()[0]).toMatchObject({ kind: "transaction", verb: "filed", thingId: "corner", thingName: "Corner Market" });
    expect(await send("POST", "/categorizations", filing("", "Shopping"))).toEqual(["Filed Corner Market: Shopping"]);
    expect(await send("POST", "/categorizations", filing("Shopping", "Shopping"))).toEqual(["Filed Corner Market: Shopping"]);
  });

  test("review filing leaves one line per row, and a dry run none", async () => {
    repo.upsertTransactions([txn("u1", "Invented Bakery", null), txn("u2", "Invented Florist", null)], "csv");
    const list = await request("GET", "/review");
    const body = { batch: list.batch, numbers: list.rows.map((r: { number: number }) => r.number), category: "Groceries" };
    expect(await send("POST", "/review/file", { ...body, dryRun: true })).toEqual([]);
    expect((await send("POST", "/review/file", body)).sort()).toEqual(["Filed Invented Bakery: Groceries", "Filed Invented Florist: Groceries"]);
  });

  test("undoing a filing, once", async () => {
    const { id } = await request("POST", "/categorizations", filing("Shopping", "Groceries"));
    expect(await send("POST", `/categorizations/${id}/undo`)).toEqual(["Undid the filing of Corner Market: Groceries to Shopping"]);
    expect(verbs()).toEqual(["filed", "filed"]);
    expect(await send("POST", `/categorizations/${id}/undo`)).toEqual([]);
  });
});

const whatIf = { scenarioId: "car", salaryGrossAnnualCents: 5000000, salaryFromPeriod: null, changes: [], rows: [] };

describe("what-ifs", () => {
  test("added, changed, renamed, changed by its row and deleted", async () => {
    expect(await send("POST", `/plans/${P}/what-ifs`, { id: "car", name: "New car" })).toEqual([`Added the what-if "New car"`]);
    expect(await send("PUT", "/scenarios/car/what-if", whatIf)).toEqual([`Changed the what-if "New car"`]);
    const scenario = () => repo.getScenario("car")!;
    expect(await send("POST", "/scenarios", { ...scenario(), name: "Used car" })).toEqual(["Renamed a what-if: New car to Used car"]);
    expect(lines().at(-1)).toMatchObject({ kind: "what-if", verb: "did", thingId: "car" });
    expect(await send("POST", "/scenarios", { ...scenario(), isDefault: true })).toEqual([`Changed the what-if "Used car"`]);
    expect(await send("DELETE", "/scenarios/car")).toEqual([`Deleted the what-if "Used car"`]);
    expect(await send("POST", "/scenarios", { id: "boat", planId: P, name: "Boat", isDefault: false, income: { kind: "plan" }, expenseDeltas: [], createdAt: "2027-01-15T12:00:00.000Z" }))
      .toEqual([`Added the what-if "Boat"`]);
    expect(verbs()).toEqual(["added", "changed", "did", "changed", "deleted", "added"]);
  });
});

describe("goals", () => {
  test("added, changed, archived, unarchived and deleted", async () => {
    expect(await send("POST", "/goals", trip)).toEqual([`Added the goal "Trip"`]);
    expect(await send("POST", "/goals", { ...trip, targetAmountCents: 400000 })).toEqual([`Changed the goal "Trip"`]);
    expect(await send("POST", "/goals", { ...trip, archivedAt: "2027-01-15T12:00:00.000Z" })).toEqual([`Archived the goal "Trip"`]);
    expect(await send("POST", "/goals", trip)).toEqual([`Unarchived the goal "Trip"`]);
    expect(await send("DELETE", "/goals/trip")).toEqual([`Deleted the goal "Trip"`]);
    expect(verbs()).toEqual(["added", "changed", "did", "did", "deleted"]);
    expect(lines().map((l) => l.thingId)).toEqual(Array(5).fill("trip"));
  });

  test("marked complete and not complete", async () => {
    repo.upsertGoal(trip);
    expect(await send("POST", "/goals/trip/state", { completed: true })).toEqual([`Marked the goal "Trip" complete`]);
    expect(await send("POST", "/goals/trip/state", { completed: false })).toEqual([`Marked the goal "Trip" not complete`]);
    expect(verbs()).toEqual(["did", "did"]);
  });

  test("starting its cost on a line, and the line that moved", async () => {
    repo.upsertGoal(trip);
    expect(await send("POST", "/goals/trip/state", { startCost: { planId: P, line: "Groceries", mode: "existing" } }))
      .toEqual([`Started the cost of the goal "Trip"`, "Changed the Groceries budget from January 2027: $600 to $720"]);
    expect(verbs()).toEqual(["did", "changed"]);
  });

  test("starting its cost on a new line", async () => {
    repo.upsertGoal(trip);
    expect(await send("POST", "/goals/trip/state", { startCost: { planId: P, line: "Travel", mode: "new" } }))
      .toEqual([`Started the cost of the goal "Trip"`, "Changed the Travel budget from January 2027: $120"]);
  });

  test("its accounts", async () => {
    repo.upsertGoal(trip);
    const links = [{ accountId: "checking", mode: "fixed", amountCents: 1000 }];
    expect(await send("PUT", "/goals/trip/links", links)).toEqual([`Changed the accounts for the goal "Trip"`]);
    expect(await send("PUT", "/goals/trip/links", links)).toEqual([]);
  });
});
