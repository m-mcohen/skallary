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

describe("budget amounts with a change from a month in force", () => {
  const april = () => vi.setSystemTime(new Date("2027-04-15T12:00:00.000Z"));

  test("then every month: the old amount is this month's", async () => {
    april();
    expect(await change("Groceries", 65000, "2027-04")).toEqual(["Changed the Groceries budget from April 2027: $600 to $650"]);
    expect(await change("Groceries", 70000)).toEqual(["Changed the Groceries budget: $650 to $700"]);
    expect(lines().at(-1)!.thingId).toBe(`${P}:Groceries:`);
  });

  test("then back to suggested", async () => {
    april();
    await change("Gifts", 9000, "2027-04");
    expect(await send("POST", `/plans/${P}/lines/Gifts/reset`)).toEqual(["Put the Gifts budget back to the suggested amount: $90 to $0"]);
  });

  test("back to suggested when the every-month amount already was", async () => {
    april();
    const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, 3 + i, 10)).toISOString().slice(0, 10));
    repo.upsertTransactions(months.map((date) => txn(`m${date}`, "Corner Market", "Groceries", date, -60000)), "csv");
    await change("Groceries", 65000, "2027-04");
    expect(await send("POST", `/plans/${P}/lines/Groceries/reset`))
      .toEqual(["Put the Groceries budget back to the suggested amount from April 2027: $650 to $600"]);
  });

  test("every-month lines valued from different months are never joined", async () => {
    april();
    await change("Groceries", 65000, "2027-04");
    // April already has $650, so January speaks for the first change, and April for the second.
    expect(await change("Groceries", 65000)).toEqual(["Changed the Groceries budget: $600 to $650"]);
    expect(await change("Groceries", 60000)).toEqual(["Changed the Groceries budget: $650 to $600"]);
    expect(lines().map(lineText).slice(1)).toEqual(["Changed the Groceries budget: $600 to $650", "Changed the Groceries budget: $650 to $600"]);
    expect(lines().slice(1).map((l) => l.thingId)).toEqual([`${P}:Groceries:2027-01`, `${P}:Groceries:`]);
  });

  test("then the same amount every month: nothing moved", async () => {
    await change("Groceries", 65000, "2027-01");
    expect(await change("Groceries", 65000)).toEqual([]);
  });

  test("on a line made from a month", async () => {
    april();
    expect(await change("Pets", 4000, "2027-04")).toEqual(["Changed the Pets budget from April 2027: $40"]);
    expect(await change("Pets", 3000)).toEqual(["Changed the Pets budget: $40 to $30"]);
  });

  test("one month on its own", async () => {
    expect(await send("POST", "/budget-lines", { planId: P, planningCategory: "Groceries", period: "2027-03", amountCents: 70000 }))
      .toEqual(["Changed the Groceries budget for March 2027: $600 to $700"]);
    expect(lines()[0].thingId).toBe(`${P}:Groceries:2027-03`);
  });

  test("when this month did not move, the first month that did", async () => {
    april();
    await send("POST", "/budget-lines", { planId: P, planningCategory: "Groceries", period: "2027-04", amountCents: 80000 });
    expect(await change("Groceries", 70000)).toEqual(["Changed the Groceries budget: $600 to $700"]);
  });

  test("months past the budget's end are not looked at", async () => {
    expect(await send("POST", "/budget-lines", { planId: P, planningCategory: "Groceries", period: "2028-02", amountCents: 70000 })).toEqual([]);
  });

  test("then set up budget", async () => {
    april();
    await change("Groceries", 65000, "2027-04");
    expect(await send("POST", `/plans/${P}/apply-setup`, { lines: [{ line: "Groceries", amountCents: 70000 }] }))
      .toEqual(["Changed the Groceries budget: $650 to $700"]);
  });

  test("then stopping the Charity line", async () => {
    april();
    await change("Charity", 15000, "2027-04");
    const { stop } = await request("GET", "/charity-line");
    expect(await send("POST", "/charity-line/stop", { cents: stop.cents, token: stop.token }))
      .toEqual(["Stopped planning a monthly amount for Charity from April 2027: $150 to $0"]);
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

test("a what-if id is used as it is stored, spaces and all", async () => {
  const boat = { id: "boat ", planId: P, name: "Boat", isDefault: false, income: { kind: "plan" }, expenseDeltas: [], createdAt: "2027-01-15T12:00:00.000Z" };
  expect(await send("POST", "/scenarios", boat)).toEqual([`Added the what-if "Boat"`]);
  expect(lines()[0].thingId).toBe("boat ");
});

describe("goals", () => {
  test("a change to the goal and then to its accounts stay two lines", async () => {
    repo.upsertGoal(trip);
    await send("POST", "/goals", { ...trip, targetAmountCents: 400000 });
    await send("PUT", "/goals/trip/links", [{ accountId: "checking", mode: "fixed", amountCents: 1000 }]);
    expect(lines().map(lineText)).toEqual([`Changed the goal "Trip"`, `Changed the accounts for the goal "Trip"`]);
  });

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
