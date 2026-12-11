import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runAppVerb } from "../../cli/app-verbs.js";

let writes: { method: string; path: string; body: any }[];
let plans: any[];
let lines: any[];
let scenarios: any[];
let whatIfs: any[];
let output: string[];
let progress: Record<string, unknown>;
beforeEach(() => {
  progress = { household: "done", finishedAt: "2026-01-05T12:00:00.000Z" };
  writes = []; output = [];
  plans = [{ id: "p", name: "2026", startDate: "2026-01-01", endDate: "2026-12-31" }];
  lines = [
    { planId: "p", planningCategory: "Rent", period: null, amountCents: 100000 },
    { planId: "p", planningCategory: "Rent", period: "2026-12", amountCents: 900000 },
    { planId: "p", planningCategory: "Rent", period: "2026-12", origin: "change", amountCents: 120000 },
  ];
  scenarios = []; whatIfs = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace(/^\/api/, "");
    // Every app verb first asks whether the app is the sample; this one is not.
    if (path === "/instance") return new Response(JSON.stringify({ sample: false }));
    const method = init.method;
    if (method === "GET") {
      const result = ({ "/plans": plans, "/plans/p/budget-lines": lines, "/plans/p/scenarios": scenarios, "/plans/old/scenarios": [{ id: "trip-2" }], "/plans/p/what-ifs": whatIfs, "/settings/setup-progress": progress } as Record<string, unknown>)[path];
      if (result === undefined) throw new Error(`Unexpected GET ${path}`);
      return new Response(JSON.stringify(result));
    }
    const body = JSON.parse(String(init.body));
    writes.push({ method: method!, path, body });
    return new Response(JSON.stringify({ scenarioId: body.id, salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] }));
  }));
});
afterEach(() => vi.unstubAllGlobals());
const run = (...args: string[]) => runAppVerb(args, { base: "http://127.0.0.1:4357", dryRun: args.includes("--dry-run"), out: (line) => output.push(line) }, "2026-11-20");
const change = () => writes.find((w) => w.method === "PUT")?.body.changes[0];

test("raise adds dollars to the usual monthly line", async () => {
  expect(await run("what-if", "add", "Rent up", "--raise", "rent", "200")).toBe(true);
  expect(writes[0]).toEqual({ method: "POST", path: "/plans/p/what-ifs", body: { id: "rent-up", name: "Rent up" } });
  expect(change()).toMatchObject({ kind: "change", planningCategory: "Rent", amountCents: 140000, fromPeriod: "2026-12" });
  expect(writes[1].body.rows).toEqual([{ kind: "change", refId: change().id, position: 0, on: true }]);
  expect(output.join("\n")).toContain("Open What if");
});
test("set replaces the line and accepts zero as a cut", async () => {
  await run("what-if", "add", "No rent", "--set", "Rent", "0");
  expect(change()).toMatchObject({ kind: "change", amountCents: 0 });
});
test("new adds a monthly cost", async () => {
  await run("what-if", "add", "Lessons", "--new", "Music lessons", "80");
  expect(change()).toMatchObject({ kind: "add", planningCategory: "Music lessons", amountCents: 8000 });
});
test("once defaults to next month", async () => {
  await run("what-if", "add", "Trip", "--once", "Trip fare", "2000");
  expect(change()).toMatchObject({ kind: "one-time", label: "Trip fare", amountCents: 200000, fromPeriod: "2026-12" });
});
test("once accepts a named month", async () => {
  await run("what-if", "add", "Trip", "--once", "Trip fare", "2000", "--month", "2027-06");
  expect(change()).toMatchObject({ kind: "one-time", fromPeriod: "2027-06" });
});
test("raise on a missing line is refused naming the line", async () => {
  await expect(run("what-if", "add", "Change", "--raise", "Missing", "20")).rejects.toThrow('No budget line named "Missing"');
  expect(writes).toEqual([]);
});
test("two change flags refused", async () => {
  await expect(run("what-if", "add", "Change", "--set", "Rent", "20", "--new", "Food", "30")).rejects.toThrow("Choose exactly one");
  expect(writes).toEqual([]);
});
test("no budget year refused with the Set up budget message", async () => {
  plans = [];
  await expect(run("what-if", "add", "Trip", "--once", "Fare", "20")).rejects.toThrow(
    "No budget year in the app yet. Open Budget and choose Set up budget first.");
  expect(writes).toEqual([]);
});
test("before the interview is finished, the refusal points to its Make this year's budget step", async () => {
  plans = [];
  progress = { household: "done" };
  await expect(run("what-if", "add", "Rent up", "--raise", "Rent", "200")).rejects.toThrow(
    "No budget year in the app yet. In the setup interview, go to its last step, Your first budget, and choose Make this year's budget.");
  expect(writes).toEqual([]);
});
test("taken names receive the next free suffix", async () => {
  scenarios = [{ id: "trip" }];
  plans.push({ id: "old", name: "2025", startDate: "2025-01-01", endDate: "2025-12-31" });
  await run("what-if", "add", "Trip", "--once", "Fare", "20");
  expect(writes[0].body.id).toBe("trip-3");
});
test("list names each what-if and its changes", async () => {
  scenarios = [{ id: "trip", name: "Summer trip" }];
  whatIfs = [{ scenarioId: "trip", changes: [{ kind: "one-time", label: "Fare", amountCents: 200000, fromPeriod: "2027-06" }] }];
  expect(await run("what-if", "list")).toBe(true);
  expect(output).toEqual(["Summer trip: Fare: $2,000.00 once in 2027-06"]);
});
test("invalid input is refused before creating a what-if", async () => {
  for (const args of [["--once", "Fare", "20", "--month", "2027-13"], ["--new", "Food", "-1"], ["--set", "Rent", "20", "--month", "2027-01"], ["--new", "Food", "20", "--from", "2027-01"]]) {
    await expect(run("what-if", "add", "Change", ...args)).rejects.toThrow();
  }
  expect(writes).toEqual([]);
});
test("dry run previews creation and changes without writing", async () => {
  await run("what-if", "add", "Trip", "--once", "Fare", "20", "--dry-run");
  expect(writes).toEqual([]);
  expect(output[0]).toBe("This was a dry run, so nothing was changed.");
  expect(output[1]).toMatch(/^Without --dry-run, the result would be: Added "Trip": /);
  expect(output.join("\n")).not.toMatch(/PUT|POST|scenarios/);
});
test("--new with the name of an existing line, in any case, points to --raise and adds nothing", async () => {
  await expect(run("what-if", "add", "More rent", "--new", "rent", "80")).rejects.toThrow(
    '"Rent" is already a budget line. To add to it, use --raise "Rent" 80.');
  expect(writes).toEqual([]);
});
test("an interview never started keeps the Set up budget wording", async () => {
  plans = [];
  progress = {};
  await expect(run("what-if", "add", "Rent up", "--raise", "Rent", "200")).rejects.toThrow(
    "No budget year in the app yet. Open Budget and choose Set up budget first.");
});
