// The recorder's own rules: what leaves no line, what happens when recording fails, and who is named.
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import express from "express";
import { join } from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { lineText } from "../../src/domain/history.js";
import type { BankFeed } from "../../server/feeds/bankFeed.js";

const ME = "alex@example.net", SAM = "sam@example.net", PHONE = "100.64.0.7";
const SETTINGS = { SKALLARY_ALLOWED_DEVICES: PHONE, SKALLARY_SIGN_IN_ME: ME, SKALLARY_SIGN_IN_PARTNER: SAM };
const savedEnv = { ...process.env };
const P = "plan-2027";
const goal = { id: "trip", name: "Invented trip", targetAmountCents: 300000 };

let repo: import("../../src/data/repo.node.js").NodeRepository;
let store: ReturnType<typeof import("../../src/data/history.store.js").historyStore>;
let recorder: typeof import("../../server/history/recorder.js");
let actions: typeof import("../../server/history/actions.js");
let server: Server | undefined;
let base: string;
let logged: string[];

beforeEach(async () => {
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-history-recorder-"));
  for (const name of ["SKALLARY_ALLOWED_HOSTS", ...Object.keys(SETTINGS)]) delete process.env[name];
  repo = (await import("../../server/db/openDb.js")).openRepo();
  store = (await import("../../src/data/history.store.js")).historyStore(repo.connection());
  recorder = await import("../../server/history/recorder.js");
  actions = await import("../../server/history/actions.js");
  logged = [];
  vi.spyOn(console, "error").mockImplementation((...args) => void logged.push(args.join(" ")));
});
afterEach(async () => {
  vi.restoreAllMocks();
  const open = server;
  server = undefined;
  if (!open) return;
  open.closeAllConnections();
  await new Promise<void>((resolve) => open.close(() => resolve()));
});
afterAll(() => {
  process.env = savedEnv;
});

async function start(): Promise<void> {
  const { buildApp } = await import("../../server/app.js");
  const app = buildApp();
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}/api`;
}
const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const shown = () => store.list({}).lines.reverse().map(lineText);

describe("what leaves a line", () => {
  test("a refused change leaves no line", async () => {
    await start();
    expect((await send("POST", "/goals", { ...goal, name: "" })).status).toBe(400);
    // A row with no look makes its line from the answer, so only the status keeps a refusal out.
    expect((await send("POST", "/plans/no-such-plan/big-months", {})).status).toBe(400);
    expect(shown()).toEqual([]);
    expect(recorder.lastMissedAt()).toBeNull();
  });

  test("saving the same what-if again leaves no line", async () => {
    repo.createPlan({ id: P, name: "2027", startDate: "2027-01-01", endDate: "2027-12-31" });
    repo.createWhatIf(P, "car", "New car", "2027-01-15T12:00:00.000Z");
    await start();
    const same = { scenarioId: "car", salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] };
    expect((await send("PUT", "/scenarios/car/what-if", same)).status).toBe(204);
    expect(shown()).toEqual([]);
    expect(recorder.lastMissedAt()).toBeNull();
  });

  test("other capitals and a trailing slash are recorded", async () => {
    await start();
    expect((await send("POST", "/Goals/", goal)).status).toBe(204);
    expect(shown()).toEqual([`Added the goal "Invented trip"`]);
  });

  test("a successful change with no row is counted as missed, and one marked not recorded is not", async () => {
    await start();
    actions.ACTIONS["POST /goals"] = actions.NOT_RECORDED;
    expect((await send("POST", "/goals", goal)).status).toBe(204);
    expect(recorder.lastMissedAt()).toBeNull();
    expect(logged).toEqual([]);
    delete actions.ACTIONS["POST /goals"];
    expect((await send("POST", "/goals", goal)).status).toBe(204);
    expect(recorder.lastMissedAt()).not.toBeNull();
    expect(shown()).toEqual([]);
    expect(logged).toEqual(["History: a change with no entry in the list was not recorded"]);
  });
});

test("the body is read when the answer goes out, so a route may parse its own", async () => {
  const app = express();
  app.use(express.json(), recorder.historyRecorder(() => "app"));
  app.post("/late", (req, res) => {
    req.body = { name: "Invented late name" };
    res.status(204).end();
  });
  actions.ACTIONS["POST /late"] = {
    entries: (c) => [{ kind: "setting", verb: "did", thingId: "late", thingName: null, said: c.body.name, oldValue: null, newValue: null }],
  };
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  expect((await send("POST", "/late", {})).status).toBe(204);
  expect(shown()).toEqual(["Invented late name"]);
});

describe("when recording fails", () => {
  const route = (key: string) => `History: a change could not be recorded (${key})`;

  test("a failed write leaves the change and the answer alone", async () => {
    await start();
    repo.connection().exec("DROP TABLE history");
    expect((await send("POST", "/goals", goal)).status).toBe(204);
    expect(repo.listGoals().map((g) => g.name)).toEqual(["Invented trip"]);
    expect(recorder.lastMissedAt()).not.toBeNull();
    expect(repo.getSetting("history_missed_at")).toBe(recorder.lastMissedAt());
    expect(logged).toEqual([route("POST /goals")]);
    // The saved time outlasts a restart.
    const saved = repo.getSetting("history_missed_at");
    vi.resetModules();
    expect((await import("../../server/history/recorder.js")).lastMissedAt()).toBe(saved);
  });

  test("a mark that could not be saved is saved after the next line, and never over a newer one", async () => {
    await start();
    actions.ACTIONS["POST /wishlist"] = { entries: () => { throw new Error("Invented failure"); } };
    const locked = vi.spyOn(repo, "setSetting").mockImplementation(() => { throw new Error("database is locked"); });
    const wish = { id: "lamp", name: "Lamp", costCents: 5000, kind: "wish", priority: 1, targetDate: null, planningCategory: null };
    expect((await send("POST", "/wishlist", wish)).status).toBe(204);
    locked.mockRestore();
    const missedAt = recorder.lastMissedAt();
    expect(missedAt).not.toBeNull();
    expect(repo.getSetting("history_missed_at")).toBeNull();
    repo.setSetting("history_missed_at", "2000-01-01T00:00:00.000Z");
    expect((await send("POST", "/goals", goal)).status).toBe(204);
    expect(repo.getSetting("history_missed_at")).toBe(missedAt);
    repo.setSetting("history_missed_at", "2999-01-01T00:00:00.000Z");
    expect((await send("POST", "/goals", { ...goal, id: "boat", name: "Invented boat" })).status).toBe(204);
    expect(shown()).toHaveLength(2);
    expect(repo.getSetting("history_missed_at")).toBe("2999-01-01T00:00:00.000Z");
  });

  const broken = () => { throw new Error(`Invented failure naming ${ME}`); };
  const wish = { id: "lamp", name: "Lamp", costCents: 5000, kind: "wish", priority: 1, targetDate: null, planningCategory: null };
  let looks = 0;
  for (const [what, action] of [
    ["first look", { look: broken, entries: () => [] }],
    ["second look", { look: () => (looks++ ? broken() : null), entries: () => [] }],
    ["sentence", { entries: broken }],
  ] as const) {
    test(`a failed ${what} leaves the change and the answer alone`, async () => {
      looks = 0;
      await start();
      actions.ACTIONS["POST /wishlist"] = action;
      expect((await send("POST", "/wishlist", wish)).status).toBe(204);
      expect(repo.listWishlistItems().map((w) => w.name)).toEqual(["Lamp"]);
      expect(shown()).toEqual([]);
      expect(recorder.lastMissedAt()).not.toBeNull();
      expect(logged).toEqual([route("POST /wishlist")]);
    });
  }
});

describe("a record that should be there after a change, and is not", () => {
  // The route and the first look find it; the look after does not.
  function goneAfter(method: "getScenario" | "listGoals", calls: number) {
    const real = (repo[method] as (...a: unknown[]) => unknown).bind(repo);
    let n = 0;
    vi.spyOn(repo, method).mockImplementation(((...args: unknown[]) =>
      (++n > calls ? (method === "listGoals" ? [] : null) : real(...args))) as never);
  }
  const whatIf = { scenarioId: "car", salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] };
  const boat = { id: "boat", planId: P, name: "Boat", isDefault: false, income: { kind: "plan" }, expenseDeltas: [], createdAt: "2027-01-15T12:00:00.000Z" };
  const stored = { id: "trip", name: "Invented trip", goalType: "savings", targetAmountCents: 300000, targetDate: null, priority: 1, currentAmountCents: 0, plannedMonthlyCents: 0, notes: "", archivedAt: null } as const;

  for (const [method, path, body, lookup, calls] of [
    ["POST", "/scenarios", boat, "getScenario", 1],
    ["PUT", "/scenarios/car/what-if", whatIf, "getScenario", 2],
    ["POST", "/goals", goal, "listGoals", 2],
    ["PUT", "/goals/trip/links", [], "listGoals", 2],
  ] as const) {
    test(`${method} ${path} counts as missed`, async () => {
      repo.createPlan({ id: P, name: "2027", startDate: "2027-01-01", endDate: "2027-12-31" });
      repo.createWhatIf(P, "car", "New car", "2027-01-15T12:00:00.000Z");
      repo.upsertGoal(stored);
      await start();
      goneAfter(lookup, calls);
      expect((await send(method, path, body)).status).toBe(204);
      expect(shown()).toEqual([]);
      expect(logged).toHaveLength(1);
      expect(logged[0]).toMatch(/^History: a change could not be recorded/);
    });
  }

  test("a filing, a budget or a goal that cannot be found is an error, not an empty list", () => {
    const run = (key: string, answer: unknown, params: Record<string, string> = {}, before: unknown = null) => {
      const action = actions.ACTIONS[key] as import("../../server/history/actions.js").Action;
      return () => action.entries({ params, query: {}, body: {}, answer }, before, { goal: null, budget: { plans: [], lines: {} } });
    };
    expect(run("POST /categorizations", { id: 999 })).toThrow();
    expect(run("POST /review/file", { rows: [{ filingId: 999 }] })).toThrow();
    expect(run("POST /categorizations/:id/undo", { undone: true }, { id: "999" })).toThrow();
    expect(run("POST /plans", { id: "no-such-plan" })).toThrow();
    expect(run("POST /plans/:planId/what-ifs", { scenarioId: "no-such-what-if" })).toThrow();
    expect(run("POST /goals/:id/state", null, { id: "trip" }, { goal: null, budget: { plans: [], lines: {} } })).toThrow();
    expect(run("POST /categorizations/:id/undo", { undone: false }, { id: "999" })()).toEqual([]);
    expect(run("POST /setup/finish", { created: false })()).toEqual([]);
  });
});

test("an answer is the same with and without the recorder, and is recorded once", async () => {
  let callbacks = 0;
  const answers = async (record: boolean) => {
    const app = express();
    app.use(express.json());
    if (record) app.use(recorder.historyRecorder(() => "app"));
    app.post("/json", (_req, res) => void res.status(201).json({ name: "Invented caf\u00e9" }));
    app.post("/empty", (_req, res) => void res.status(204).end());
    app.post("/encoded", (_req, res) => {
      res.setHeader("Content-Type", "text/plain");
      res.end("696e76656e746564", "hex", () => void callbacks++);
    });
    const listening = await new Promise<Server>((resolve) => { const s: Server = app.listen(0, "127.0.0.1", () => resolve(s)); });
    const out = [];
    for (const path of ["/json", "/empty", "/encoded"]) {
      const res = await fetch(`http://127.0.0.1:${(listening.address() as AddressInfo).port}${path}`, { method: "POST" });
      const headers = Object.fromEntries([...res.headers].filter(([name]) => name !== "date"));
      out.push({ status: res.status, headers, body: await res.text() });
    }
    listening.closeAllConnections();
    await new Promise<void>((resolve) => listening.close(() => resolve()));
    return out;
  };
  for (const path of ["/json", "/empty", "/encoded"]) {
    actions.ACTIONS[`POST ${path}`] = {
      entries: () => [{ kind: "setting", verb: "did", thingId: path, thingName: null, said: path, oldValue: null, newValue: null }],
    };
  }
  const plain = await answers(false);
  expect(shown()).toEqual([]);
  expect(await answers(true)).toEqual(plain);
  expect(plain.map((a) => [a.status, a.body])).toEqual([[201, '{"name":"Invented caf\u00e9"}'], [204, ""], [200, "invented"]]);
  expect(shown()).toEqual(["/json", "/empty", "/encoded"]);
  await vi.waitFor(() => expect(callbacks).toBe(2));
});

describe("who", () => {
  const device = (login: string) => ({ "x-forwarded-for": PHONE, "tailscale-user-login": login });
  const change = (amountCents: number, headers: Record<string, string>) =>
    send("POST", `/plans/${P}/lines/Groceries/change`, { fromMonth: null, amountCents }, headers);
  const budget = () => {
    repo.createPlan({ id: P, name: "2027", startDate: "2027-01-01", endDate: "2099-12-31" });
    repo.setBudgetLine({ planId: P, planningCategory: "Groceries", period: null, amountCents: 60000, source: "you" });
  };

  test("two people through the proxy", async () => {
    Object.assign(process.env, SETTINGS);
    budget();
    await start();
    expect((await change(65000, device(ME))).status).toBe(200);
    expect((await change(70000, device(SAM))).status).toBe(200);
    expect(store.list({}).lines.reverse().map((l) => l.who)).toEqual(["me", "partner"]);
    expect(JSON.stringify(repo.connection().prepare("SELECT * FROM history").all())).not.toContain("@");
  });

  test("a device not on the list leaves no line", async () => {
    Object.assign(process.env, SETTINGS);
    budget();
    await start();
    expect((await change(65000, { ...device(ME), "x-forwarded-for": "100.64.0.99" })).status).toBe(403);
    expect(shown()).toEqual([]);
  });

  test("a wrong sign-in setting stops the app from being built", async () => {
    process.env.SKALLARY_SIGN_IN_ME = ME;
    await expect(start()).rejects.toThrow("SKALLARY_ALLOWED_DEVICES");
  });
});

describe("the start-up sync", () => {
  const feed = (sync: BankFeed["sync"]) => ({ autoSyncDue: () => true, sync } as unknown as BankFeed);
  const summary = { inserted: 0, updated: 0, accounts: 0, holdings: 0, errors: [], needsReconnect: false, signInNeeded: [], skipped: 0, retiredPending: 0 };
  async function startUp(sync: BankFeed["sync"]): Promise<void> {
    (await import("../../server/feeds/registry.js")).useFeedForTests(feed(sync));
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { startServer } = await import("../../server/start.js");
    const started = await startServer({ port: 0, env: { FINANCE_NO_IDLE_STOP: "1" } });
    server = started.server;
    await started.startupSync;
  }

  test("is Automatic", async () => {
    await startUp(async () => summary);
    expect(store.list({}).lines.map((l) => [l.who, lineText(l)])).toEqual([["auto", "Bank sync"]]);
  });

  const refused = { code: "gen.auth", message: "Invented refusal", accountId: null, connectionId: null };
  test("that the bank refused says nothing came", async () => {
    await startUp(async () => ({ ...summary, needsReconnect: true, errors: [refused] }));
    expect(shown()).toEqual(["Tried a bank sync, but the bank sent nothing"]);
  });

  test("that brought some accounts despite an error is a bank sync", async () => {
    await startUp(async () => ({ ...summary, accounts: 1, errors: [refused] }));
    expect(shown()).toEqual(["Bank sync"]);
  });

  test("that fails leaves no line", async () => {
    await startUp(async () => { throw new Error("Invented bank trouble"); });
    expect(shown()).toEqual([]);
  });

  test("starts all the same when its line cannot be written", async () => {
    repo.connection().exec("DROP TABLE history");
    await startUp(async () => summary);
    expect(recorder.lastMissedAt()).not.toBeNull();
    expect(logged).toEqual(["History: a change could not be recorded (POST /bank/sync)"]);
  });
});
