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

const stored = () => JSON.stringify(repo.connection().prepare("SELECT * FROM history").all());
const insurer = () => repo.upsertTransactions([txn("premium", "Invented Insurer", "Shopping", "2027-01-10", -95000)], "csv");
const bill = { planningCategory: "Groceries", label: "Car insurance", payeeKey: "invented insurer", accountId: null, amountCents: 90000, months: ["01"] };

describe("recurring", () => {
  test("a yearly bill added, changed, left alone and deleted", async () => {
    expect(await send("POST", "/yearly/bills", bill)).toEqual([`Added the yearly bill "Car insurance": $900`]);
    expect(lines()[0]).toMatchObject({ kind: "recurring", verb: "added", thingId: "bill:1" });
    expect(await send("PUT", "/yearly/bills/1", bill)).toEqual([]);
    expect(await send("PUT", "/yearly/bills/1", { ...bill, amountCents: 95000 })).toEqual([`Changed the yearly bill "Car insurance": $900 to $950`]);
    vi.setSystemTime(new Date("2027-01-15T13:00:00.000Z"));
    expect(await send("PUT", "/yearly/bills/1", { ...bill, amountCents: 95000, label: "Auto" })).toEqual([`Changed the yearly bill "Auto"`]);
    expect(await send("DELETE", "/yearly/bills/1")).toEqual([`Deleted the yearly bill "Auto": was $950`]);
  });

  test("what was said about a yearly bill's payment", async () => {
    insurer();
    await send("POST", "/yearly/bills", bill);
    const event = (kind: string, extra: object = {}) => send("POST", "/yearly/bills/1/events", { kind, obligationYear: 2027, dueMonth: "2027-01", ...extra });
    expect(await event("picked", { sourceTransactionId: "premium" })).toEqual(["Picked the payment for Car insurance"]);
    expect(await event("told-new-amount")).toEqual(["Accepted the new amount of Car insurance"]);
    expect(await event("ticked")).toEqual(["Marked Car insurance as paid"]);
    expect(await event("still-exists")).toEqual(["Kept Car insurance"]);
    expect(await event("gone")).toEqual(["Marked Car insurance as gone"]);
    expect(lines().slice(1).map((l) => [l.kind, l.verb, l.thingId])).toEqual(Array(5).fill(["recurring", "did", "bill:1"]));
  });

  describe("a yearly bill whose payment taught another amount", () => {
    const due = { ...bill, months: ["02"] };
    beforeEach(async () => {
      await send("POST", "/yearly/bills", due);
      repo.upsertTransactions([txn("premium", "Invented Insurer", "Shopping", "2027-02-10", -95000)], "csv");
      vi.setSystemTime(new Date("2027-03-15T12:00:00.000Z"));
    });
    const edit = (changes: object) => send("PUT", "/yearly/bills/1", { ...due, ...changes });
    const rowAmount = () => (repo.connection().prepare("SELECT amount_cents AS cents FROM yearly_bills").get() as { cents: number }).cents;

    test("months only: no amounts", async () => {
      expect(await edit({ months: ["02", "08"] })).toEqual([`Changed the yearly bill "Car insurance"`]);
      expect(rowAmount()).toBe(95000);
    });
    test("budget line only: no amounts", async () => {
      expect(await edit({ planningCategory: "Gifts" })).toEqual([`Changed the yearly bill "Car insurance"`]);
      expect(rowAmount()).toBe(95000);
    });
    test("a typed amount: old and new", async () => {
      expect(await edit({ amountCents: 99000 })).toEqual([`Changed the yearly bill "Car insurance": $900 to $990`]);
    });
  });

  test("an occasional extra", async () => {
    const extra = { planningCategory: "Gifts", label: "Party", amountCents: 20000, when: { kind: "once", month: "2027-06" } };
    expect(await send("POST", "/yearly/raises", extra)).toEqual([`Added the occasional extra "Party": $200`]);
    expect(await send("PUT", "/yearly/raises/1", extra)).toEqual([]);
    expect(await send("PUT", "/yearly/raises/2", { ...extra, amountCents: 25000 })).toEqual([`Changed the occasional extra "Party": $200 to $250`]);
    expect(lines().at(-1)!.thingId).toBe("raise:3");
    expect(await send("DELETE", "/yearly/raises/3")).toEqual([`Deleted the occasional extra "Party": was $250`]);
  });

  test("an expected charge", async () => {
    const charge = { label: "Gym", amountCents: 4500, planningCategory: "Groceries", accountId: null, firstPayment: "2027-02-01" };
    expect(await send("POST", "/expected-charges", charge)).toEqual([`Added the expected charge "Gym": $45`]);
    expect(await send("PUT", "/expected-charges/1", charge)).toEqual([]);
    expect(await send("PUT", "/expected-charges/1", { ...charge, amountCents: 5000 })).toEqual([`Changed the expected charge "Gym": $45 to $50`]);
    expect(await send("DELETE", "/expected-charges/1")).toEqual([`Deleted the expected charge "Gym": was $50`]);
    expect(lines().map((l) => l.thingId)).toEqual(Array(3).fill("charge:1"));
  });

  test("a holiday calendar", async () => {
    const file = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:Invented break", "DTSTART;VALUE=DATE:20270301", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const load = async (query: string) => {
      const last = lines().at(-1)?.id ?? 0;
      const response = await fetch(`${base}/holiday-calendars/import?${query}`, { method: "POST", headers: { "Content-Type": "text/calendar" }, body: file });
      expect(response.status, await response.text()).toBe(200);
      return lines().filter((l) => l.id > last).map(lineText);
    };
    expect(await load("name=School")).toEqual([`Added the holiday calendar "School"`]);
    expect(await load("name=School&calendarId=imported-1")).toEqual([`Replaced the holiday calendar "School"`]);
    expect(await send("PUT", "/holiday-calendars/imported-1", { on: false })).toEqual([`Turned off the holiday calendar "School"`]);
    expect(await send("PUT", "/holiday-calendars/imported-1", { on: false })).toEqual([]);
    expect(await send("PUT", "/holiday-calendars/us-national", { on: true })).toEqual([`Turned on the holiday calendar "US national holidays"`]);
    expect(await send("DELETE", "/holiday-calendars/imported-1")).toEqual([`Deleted the holiday calendar "School"`]);
    expect(verbs()).toEqual(["added", "did", "did", "did", "deleted"]);
  });

  test("recurring marks", async () => {
    const mark = { payeeKey: "corner gym", accountId: "checking", choice: "recurring", cadence: "monthly", label: "Corner Gym" };
    expect(await send("PUT", "/recurring-choices", mark)).toEqual(["Marked Corner Gym as recurring"]);
    vi.setSystemTime(new Date("2027-01-15T12:01:00.000Z"));
    expect(await send("PUT", "/recurring-choices", mark)).toEqual([]);
    expect(await send("PUT", "/recurring-choices", { ...mark, choice: "not_recurring" })).toEqual(["Marked Corner Gym as not recurring"]);
    expect(await send("DELETE", "/recurring-choices?payeeKey=corner%20gym&accountId=checking")).toEqual(["Cleared the recurring mark on Corner Gym"]);
  });

  test("how a line is planned", async () => {
    const said = ["Changed how Groceries is planned"];
    expect(await send("POST", "/category-settings", { planningCategory: "Groceries", recurring: true, recurringSource: "user", pinned: false })).toEqual(said);
    expect(await send("POST", "/category-settings/Groceries/pinned", { pinned: true })).toEqual(said);
    expect(await send("POST", "/category-settings/Groceries/pinned", { pinned: true })).toEqual([]);
    expect(await send("POST", "/category-settings/Groceries/recurring", { recurring: false })).toEqual(said);
    expect(await send("POST", "/category-settings/Gifts/pinned", { pinned: false })).toEqual([]);
  });
});

describe("transactions", () => {
  test("a note, never its text", async () => {
    const note = (text: string) => send("PUT", "/transaction-notes/corner", { note: text });
    expect(await note("Invented private words")).toEqual(["Added the note on Corner Market"]);
    expect(await note("Invented private words")).toEqual([]);
    expect(await note("Other private words")).toEqual(["Changed the note on Corner Market"]);
    expect(await note("")).toEqual(["Deleted the note on Corner Market"]);
    expect(lines().map((l) => [l.kind, l.verb, l.thingId])).toEqual([["transaction", "added", "note:corner"], ["transaction", "changed", "note:corner"], ["transaction", "deleted", "note:corner"]]);
    expect(stored()).not.toContain("private words");
  });

  test("the shown name, and a transaction that is not there", async () => {
    repo.upsertMerchantRename({ sourceName: "Corner Market", displayName: "The Corner", createdAt: "2027-01-01T00:00:00.000Z" });
    expect(await send("PUT", "/transaction-notes/corner", { note: "x" })).toEqual(["Added the note on The Corner"]);
    expect(await send("PUT", "/transaction-notes/nowhere", { note: "x" })).toEqual(["Added the note on a transaction"]);
    expect(lines().at(-1)!.thingName).toBeNull();
  });

  test("charity and HSA marks", async () => {
    expect(await send("PUT", "/maaser-marks/corner", { kind: "not_maaser", countedCents: null })).toEqual(["Changed the charity mark on Corner Market"]);
    expect(await send("PUT", "/maaser-marks/corner", { kind: "not_maaser", countedCents: null })).toEqual([]);
    expect(await send("DELETE", "/maaser-marks/corner")).toEqual(["Cleared the charity mark on Corner Market"]);
    repo.upsertAccounts([{ id: "hsa", name: "Invented HSA", type: "depository", institution: "Invented Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }]);
    await send("PUT", "/pots/hsa", { on: true, name: "HSA", startMonth: "2027-01", categories: ["Shopping"], accountId: "hsa" });
    expect(await send("PUT", "/pots/hsa/marks/corner", { kind: "not_hsa" })).toEqual(["Changed the HSA mark on Corner Market"]);
    expect(await send("PUT", "/pots/hsa/marks/corner", { kind: "not_hsa" })).toEqual([]);
    expect(await send("DELETE", "/pots/hsa/marks/corner")).toEqual(["Cleared the HSA mark on Corner Market"]);
  });

  test("a change to one transaction, and undoing it", async () => {
    expect(await send("POST", "/transaction-adjustments", { matchKind: "id", sourceTransactionId: "corner", action: "exclude" }))
      .toEqual(["Changed one transaction from Corner Market"]);
    const { id } = repo.connection().prepare("SELECT id FROM transaction_adjustments").get() as { id: number };
    expect(await send("DELETE", `/transaction-adjustments/${id}`)).toEqual(["Undid a change to one transaction from Corner Market"]);
    expect(await send("DELETE", `/transaction-adjustments/${id}`)).toEqual([]);
    expect(verbs()).toEqual(["changed", "did"]);
    expect(await send("POST", "/transaction-adjustments", { matchKind: "category_amount", matchCategory: "Shopping", action: "exclude" }))
      .toEqual(["Changed how matching transactions count"]);
  });

  test("a blank bank category target", async () => {
    expect(await send("POST", "/category-mappings", { source: "Dining", planning: "  " })).toEqual(["Left the bank category Dining with no budget line"]);
    expect(lines()[0]).toMatchObject({ kind: "transaction", verb: "did", thingId: "mapping:Dining" });
  });

  test("a pack applied again with another choice", async () => {
    const apply = (choice: string) => send("POST", "/packs/standard-us-household/apply", { choice });
    expect(await apply("standard-rules")).toEqual([`Added the starter pack "Standard US household"`]);
    expect(await apply("categories-only")).toEqual(["Changed the starter filing choice"]);
    expect(lines().at(-1)).toMatchObject({ kind: "setting", thingId: "starter-filing" });
    repo.connection().prepare("DELETE FROM categorization_rules").run();
    expect(await apply("standard-rules")).toEqual([`Added the starter pack "Standard US household"`]);
  });

  test("bank categories", async () => {
    expect(await send("POST", "/category-mappings", { source: "Dining: Restaurants", planning: "Eating Out" }))
      .toEqual(["Mapped the bank category Dining: Restaurants to Eating Out"]);
    expect(await send("POST", "/category-mappings", { source: "Dining: Restaurants", planning: "Eating Out" })).toEqual([]);
    repo.upsertTransactions([txn("a", "A", "One"), txn("b", "B", "Two"), txn("c", "C", "Three")], "csv");
    expect(await send("POST", "/bootstrap-mappings")).toEqual(["Added 3 bank categories"]);
    expect(await send("POST", "/bootstrap-mappings")).toEqual([]);
  });

  test("filing rules", async () => {
    expect(await send("POST", "/rules", { priority: 100, payeeContains: "Corner Market", action: "categorize", toCategory: "Groceries" }))
      .toEqual(["Added the filing rule for Corner Market"]);
    const { id } = repo.getCategorizationRules()[0];
    expect(await send("DELETE", `/rules/${id}`)).toEqual(["Deleted the filing rule for Corner Market"]);
    expect(await send("DELETE", `/rules/${id}`)).toEqual([]);
    repo.upsertTransactions([txn("d1", "Invented Deli", "Groceries"), txn("d2", "Invented Deli", "Groceries")], "csv");
    expect(await send("POST", "/rules/bootstrap")).toEqual(["Added 1 filing rule from history"]);
    expect(await send("POST", "/rules/bootstrap")).toEqual([]);
    expect(await send("POST", "/rules/rederive")).toEqual([]);
    repo.upsertTransactions([txn("b1", "Invented Bakery", "Groceries"), txn("b2", "Invented Bakery", "Groceries")], "csv");
    expect(await send("POST", "/rules/rederive")).toEqual(["Rebuilt the learned filing rules"]);
  });

  test("merchant names and suggestions", async () => {
    const rename = { sourceName: "Crnr Mkt", displayName: "Corner Market" };
    expect(await send("PUT", "/merchant-renames", rename)).toEqual(["Renamed a merchant: Crnr Mkt to Corner Market"]);
    vi.setSystemTime(new Date("2027-01-15T12:01:00.000Z"));
    expect(await send("PUT", "/merchant-renames", rename)).toEqual([]);
    expect(await send("DELETE", "/merchant-renames?sourceName=crnr%20mkt")).toEqual(["Removed the new name for Crnr Mkt"]);
    const pair = { kind: "same-letters", fromName: "Crnr Mkt", intoName: "Corner Market" };
    expect(await send("PUT", "/merchant-suggestion-dismissals", pair)).toEqual(["Dismissed a suggested merchant merge"]);
    expect(await send("PUT", "/merchant-suggestion-dismissals", pair)).toEqual([]);
    const { id } = repo.listSuggestionDismissals()[0];
    expect(await send("DELETE", `/merchant-suggestion-dismissals?id=${encodeURIComponent(id)}`)).toEqual(["Brought back a suggested merchant merge"]);
  });

  test("a starter pack and the starter choice", async () => {
    expect(await send("POST", "/packs/standard-us-household/apply", { choice: "standard-rules" }))
      .toEqual([`Added the starter pack "Standard US household"`]);
    expect(await send("POST", "/packs/standard-us-household/apply", { choice: "standard-rules" })).toEqual([]);
    repo.connection().prepare("DELETE FROM categorization_rules").run();
    expect(await send("POST", "/setup/starter", { choice: "standard-rules" })).toEqual(["Chose the starter categories and rules"]);
    expect(await send("POST", "/setup/starter", { choice: "standard-rules" })).toEqual([]);
  });
});

describe("the wish list", () => {
  const lamp = { id: "lamp", name: "Lamp", costCents: 5000, kind: "wish", targetDate: null, priority: 1, planningCategory: null };
  test("added, changed, reordered and deleted", async () => {
    expect(await send("POST", "/wishlist", lamp)).toEqual([`Added the wish "Lamp"`]);
    expect(await send("POST", "/wishlist", lamp)).toEqual([]);
    expect(await send("POST", "/wishlist", { ...lamp, costCents: 6000 })).toEqual([`Changed the wish "Lamp"`]);
    await send("POST", "/wishlist", { ...lamp, id: "rug", name: "Rug", priority: 2 });
    expect(await send("PUT", "/wishlist/order", { ids: ["rug", "lamp"] })).toEqual(["Changed the order of the Wish List"]);
    expect(await send("PUT", "/wishlist/order", { ids: ["rug", "lamp"] })).toEqual([]);
    expect(await send("DELETE", "/wishlist/lamp")).toEqual([`Deleted the wish "Lamp"`]);
    expect(await send("DELETE", "/wishlist/lamp")).toEqual([]);
    expect(lines()[0]).toMatchObject({ kind: "wish", verb: "added", thingId: "wish:lamp" });
  });
});

describe("accounts", () => {
  const set = (what: string, body: object, id = "checking") => send("POST", `/accounts/${id}/${what}`, body);
  const account = (id: string, name: string) => repo.upsertAccounts([{ id, name, type: "depository", institution: "Invented Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }]);

  test("each thing set on an account", async () => {
    expect(await set("owner", { owner: "partner" })).toEqual(["Changed whose account Invented checking is"]);
    expect(await set("owner", { owner: "partner" })).toEqual([]);
    expect(await set("include", { includeInSpend: false })).toEqual(["Changed whether Invented checking counts toward spending"]);
    expect(await set("type", { type: "depository" })).toEqual(["Changed the type of Invented checking"]);
    expect(await set("drawable", { drawable: false })).toEqual(["Changed whether Invented checking counts as cash you can use"]);
    expect(await set("savings-destination", { savingsDestination: "Investing" })).toEqual(["Changed what money put away in Invented checking is for"]);
    expect(await set("archived", { archived: true })).toEqual(["Archived the account Invented checking"]);
    expect(await set("archived", { archived: false })).toEqual(["Unarchived the account Invented checking"]);
    expect(lines()[0]).toMatchObject({ kind: "account", verb: "changed", thingId: "account:checking" });
    expect(verbs().slice(-2)).toEqual(["did", "did"]);
  });

  test("saving what an account already has leaves nothing, even as the bank's guess becomes yours", async () => {
    repo.connection().prepare("UPDATE accounts SET type='depository', type_source='feed'").run();
    expect(await set("type", { type: "depository" })).toEqual([]);
    expect(await set("include", { includeInSpend: true })).toEqual([]);
    expect(await set("owner", { owner: "me" })).toEqual([]);
    expect(await set("archived", { archived: false })).toEqual([]);
    expect(await set("savings-destination", { savingsDestination: null })).toEqual([]);
    expect(await set("maaser-pot", { on: false })).toEqual([]);
    expect(await set("type", { type: "credit" }, "nowhere")).toEqual([]);
  });

  test("the charity pot account: made, moved and stopped", async () => {
    account("savings", "Invented savings");
    expect(await set("maaser-pot", { on: true })).toEqual(["Made Invented checking the charity pot account"]);
    expect(await set("maaser-pot", { on: true }, "savings")).toEqual(["Made Invented savings the charity pot account"]);
    expect(await set("maaser-pot", { on: false }, "savings")).toEqual(["Stopped using Invented savings as the charity pot account"]);
    expect(verbs()).toEqual(["did", "did", "did"]);
  });

  test("an account is named as the lists show it", async () => {
    await request("PUT", "/settings/household", { youName: "Sam", partnerName: null });
    account("caps", "SAM EVERYDAY CHECKING");
    expect(await set("include", { includeInSpend: false }, "caps")).toEqual(["Changed whether Everyday Checking counts toward spending"]);
    expect(lines().at(-1)!.thingName).toBe("Everyday Checking");
    expect(await send("POST", "/account-balances", [{ accountId: "caps", balanceCents: 100, asOf: "2027-01-15" }]))
      .toEqual(["Changed the balance of Everyday Checking"]);
    expect(lines().at(-1)!.thingName).toBe("Everyday Checking");
  });

  test("balances, one line per account that moved, no amounts", async () => {
    repo.upsertAccounts([{ id: "savings", name: "Invented savings", type: "depository", institution: "Invented Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }]);
    const rows = (a: number, b: number) => [{ accountId: "checking", balanceCents: a, asOf: "2027-01-15" }, { accountId: "savings", balanceCents: b, asOf: "2027-01-15" }];
    expect(await send("POST", "/account-balances", rows(100000, 200000))).toEqual(["Changed the balance of Invented checking", "Changed the balance of Invented savings"]);
    expect(await send("POST", "/account-balances", rows(100000, 250000))).toEqual(["Changed the balance of Invented savings"]);
    expect(await send("POST", "/account-balances", rows(100000, 250000))).toEqual([]);
    expect(stored()).not.toContain("2,000");
  });

  test.each(["/bank", "/simplefin"])("the banks, through %s", async (prefix) => {
    const feed = (await import("../../server/feeds/registry.js")).activeFeed();
    const link = vi.spyOn(feed, "link").mockResolvedValue({ alreadyLinked: false });
    vi.spyOn(feed, "relink").mockResolvedValue(undefined as never);
    vi.spyOn(feed, "sync").mockResolvedValue({} as never);
    vi.spyOn(feed, "resetBackfill").mockImplementation(() => {});
    expect(await send("POST", `${prefix}/disconnect`, { confirmed: true }), "nothing linked").toEqual([]);
    expect(await send("POST", `${prefix}/connect`)).toEqual(["Linked the banks"]);
    link.mockResolvedValue({ alreadyLinked: true });
    expect(await send("POST", `${prefix}/connect`)).toEqual([]);
    expect(await send("POST", `${prefix}/reconnect`)).toEqual(["Reconnected the banks"]);
    expect(await send("POST", `${prefix}/sync`)).toEqual(["Bank sync"]);
    repo.setSimpleFinState({ accessUrl: "https://example.net/invented-feed", lastSyncedAt: null, earliestBackfilled: null, lastErrors: [] });
    expect(await send("POST", `${prefix}/disconnect`, { confirmed: true })).toEqual(["Disconnected the banks"]);
    expect(stored()).not.toContain("example.net");
    expect(await send("POST", `${prefix}/reset-backfill`, {})).toEqual(["Set the next bank sync to look further back"]);
    expect(lines().map((l) => l.kind)).toEqual(Array(5).fill("account"));
    vi.restoreAllMocks();
  });

  test.each(["/bank", "/simplefin"])("a sync the bank refused, through %s", async (prefix) => {
    const feed = (await import("../../server/feeds/registry.js")).activeFeed();
    const errors = [{ code: "gen.auth", message: "Invented refusal", accountId: null, connectionId: null }];
    const sync = vi.spyOn(feed, "sync").mockResolvedValue({ accounts: 0, errors, needsReconnect: true } as never);
    expect(await send("POST", `${prefix}/sync`)).toEqual(["Tried a bank sync, but the bank sent nothing"]);
    vi.setSystemTime(new Date("2027-01-15T13:00:00.000Z"));
    sync.mockResolvedValue({ accounts: 2, errors } as never);
    expect(await send("POST", `${prefix}/sync`)).toEqual(["Bank sync"]);
    vi.setSystemTime(new Date("2027-01-15T14:00:00.000Z"));
    sync.mockResolvedValue({ accounts: 0, errors: [] } as never);
    expect(await send("POST", `${prefix}/sync`)).toEqual(["Bank sync"]);
    vi.restoreAllMocks();
  });

  test("the sample bank", async () => {
    vi.doMock("../../server/services/sampleBankService.js", () => ({ loadWalkthroughBank: () => ({ accounts: 1, transactions: 1 }) }));
    expect(await send("POST", "/sample/bank")).toEqual(["Loaded the sample bank"]);
    vi.doUnmock("../../server/services/sampleBankService.js");
  });
});

describe("settings", () => {
  /** One line the first time, none when the same is saved again. */
  async function once(method: string, path: string, body: unknown, said: string) {
    expect(await send(method, path, body), path).toEqual([said]);
    expect(await send(method, path, body), `${path} again`).toEqual([]);
    expect(lines().at(-1)).toMatchObject({ kind: "setting", oldValue: null, newValue: null });
  }

  test("the household", async () => {
    await once("PUT", "/settings/household", { youName: "Sam", partnerName: "Alex" }, "Changed the household names");
    await once("POST", "/settings/include-partner", { includePartner: false }, "Changed whether the partner's own accounts count");
  });

  test("salary and tax, no amounts", async () => {
    await once("POST", "/settings/salary", { premiumMonthlyCents: 12300, children: 2 }, "Changed the salary settings");
    await once("POST", "/settings/income", { currentSalary: { kind: "gross", grossAnnualCents: 7654300, fromPeriod: "2027-01" }, additionalSalary: null }, "Changed the salary");
    await once("PUT", "/settings/tax", { filingStatus: "single", children: 1 }, "Changed the tax settings");
    for (const amount of ["123", "76,543", "7654300"]) expect(stored()).not.toContain(amount);
  });

  test("the charity pot", async () => {
    await once("PUT", "/settings/charity-pot", { on: true, name: "Giving", kind: "percent", counts: { me: true, partner: true, joint: true } }, "Changed the Charity settings");
    await once("POST", "/settings/maaser-floor", { floorCents: 50000 }, "Changed the amount kept in the charity account");
  });

  test("the HSA", async () => {
    await once("PUT", "/pots/hsa", { on: true, name: "HSA", startMonth: "2027-01", categories: ["Health"] }, "Changed the HSA settings");
    await once("PUT", "/pots/hsa/account", { accountId: "checking" }, "Changed the HSA's account");
    await send("PUT", "/pots/hsa/account", { accountId: null });
    expect(await send("DELETE", "/pots/hsa/accounts/checking")).toEqual(["Removed an earlier HSA account"]);
    await once("PUT", "/pots/hsa/limits/2026", { limitCents: 400000 }, "Changed the HSA limit for 2026");
  });

  test("the other choices", async () => {
    await once("PUT", "/settings/starter-filing", { filing: "categories-only" }, "Changed the starter filing choice");
    await once("PUT", "/settings/lifestyle-groups", [{ id: 1, name: "Food", categories: ["Groceries"] }], "Changed the lifestyle groups");
    await once("PUT", "/settings/bank-grace", { "Invented Bank": 3 }, "Changed how many days to wait before a warning about a bank");
    await once("PUT", "/settings/launch-browser", { browser: "edge", profile: null }, "Changed which browser opens Skallary");
    await once("POST", "/settings/zelle-names", { on: true }, "Changed whether Zelle payments show the person's name");
    await once("POST", "/settings/seed", { lastSeedAt: "2027-01-01T00:00:00.000Z" }, "Changed the budget review date");
  });

  test("layouts and extras", async () => {
    await once("PUT", "/settings/page-layout", { hidden: ["goals"], order: {} }, "Changed the pages in the sidebar");
    const features = await request("GET", "/settings/household-features");
    await once("PUT", "/settings/household-features", { ...features, holidays: !features.holidays }, "Changed which extras are on");
    await once("PUT", "/settings/dashboard-layout", { hidden: ["income"] }, "Changed the Dashboard layout");
  });

  test("where backups are copied, never the folder", async () => {
    const folder = mkdtempSync(join(tmpdir(), "skl-history-copies-"));
    await once("PUT", "/settings/backups/copy-folder", { folder }, "Changed where backups are copied");
    expect(stored()).not.toContain("skl-history-copies-");
  });
});
