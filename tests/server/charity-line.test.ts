// tests/server/charity-line.test.ts -- "Also stop planning $X a month for Charity" on a real database:
// every open budget year in one transaction, or nothing. Values invented.
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NodeRepository } from "../../src/data/repo.node.js";

let server: Server;
let baseUrl: string;
let repo: NodeRepository;
const savedLocal = process.env.LOCALAPPDATA;
const send = (method: string, path: string, body?: unknown) =>
  fetch(`${baseUrl}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const years = ["2025", "2026", "2027", "2029"];
// Everything stored for every budget year, to prove a refused or failed stop changed nothing.
const everything = () => years.map((y) => ({ lines: repo.getBudgetLines(`p${y}`), changes: repo.listBudgetChanges(`p${y}`), big: repo.listBigMonths(`p${y}`) }));
const read = async (y: string) => (await (await send("GET", `/plans/p${y}/budget-lines`)).json()) as { planningCategory: string; period: string | null; amountCents: number }[];
const at = (lines: { planningCategory: string; period: string | null; amountCents: number }[], line: string, month: string) =>
  lines.find((l) => l.planningCategory === line && l.period === month)?.amountCents ?? lines.find((l) => l.planningCategory === line && l.period === null)?.amountCents;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 15, 12, 0));
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "fin-charity-line-"));
  const { buildApp } = await import("../../server/app.js");
  const { openRepo } = await import("../../server/db/openDb.js");
  repo = openRepo();
  for (const y of years) repo.createPlan({ id: `p${y}`, name: y, startDate: `${y}-01-01`, endDate: `${y}-12-31` });
  for (const y of years) repo.setBudgetLine({ planId: `p${y}`, planningCategory: "Groceries", period: null, amountCents: 61_000 });
  await new Promise<void>((resolve) => { server = buildApp().listen(0, "127.0.0.1", () => resolve()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  vi.useRealTimers();
  if (savedLocal === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = savedLocal;
});

test("with no Charity line in an open year, both routes refuse plainly and nothing changes", async () => {
  repo.setBudgetLine({ planId: "p2025", planningCategory: "Charity", period: null, amountCents: 12_000 });
  const before = everything();
  for (const [method, path, body] of [["GET", "/charity-line", undefined], ["POST", "/charity-line/stop", { cents: 12_000, token: "invented" }]] as const) {
    const res = await send(method, path, body);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("There is no Charity line in this year's budget or a later one, so there is nothing to stop.");
  }
  expect(everything()).toEqual(before);
});

test("the stop: every open year, past the Forecast's 24 months too, from this month on; earlier months, finished years, goals and other lines kept", async () => {
  // This year: $180 a month, a one-month $400 in March (finished) and $300 in November, a change to $200 from December.
  repo.setBudgetLine({ planId: "p2026", planningCategory: "Charity", period: null, amountCents: 18_000 });
  repo.setBudgetLine({ planId: "p2026", planningCategory: "Charity", period: "2026-03", amountCents: 40_000 });
  repo.setBudgetLine({ planId: "p2026", planningCategory: "Charity", period: "2026-11", amountCents: 30_000 });
  repo.changeLineFrom("p2026", "Charity", "2026-12", 20_000);
  repo.upsertGoal({ id: "g1", name: "Giving drive", goalType: "savings", targetAmountCents: 50_000, targetDate: null, priority: 1, currentAmountCents: 0, plannedMonthlyCents: 4_000, notes: null, archivedAt: null });
  repo.addGoalChange("p2026", "Charity", "2026-11", 4_000, "g1");
  // Next year $90 a month; 2029, beyond the Forecast's last month (October 2028), a one-month $70 in August.
  repo.setBudgetLine({ planId: "p2027", planningCategory: "Charity", period: null, amountCents: 9_000 });
  repo.setBudgetLine({ planId: "p2029", planningCategory: "Charity", period: "2029-08", amountCents: 7_000 });
  repo.addBigMonth({ planId: "p2027", planningCategory: "Charity", month: "2027-12", label: "Year-end gift", amountCents: 25_000 });

  // The button's amount, from the server's own calculation.
  const shown = await (await send("GET", "/charity-line")).json();
  expect(shown.stop).toMatchObject({ cents: 18_000, centsFrom: "2026-10", fromMonth: "2026-10" });
  expect(shown.stop.years.map((y: { planId: string }) => y.planId)).toEqual(["p2026", "p2027", "p2029"]);

  // A refused body, or an amount the line no longer plans, changes nothing.
  const before = everything();
  const token = shown.stop.token;
  for (const body of [null, {}, { cents: "180", token }, { cents: 1.5, token }, { cents: 0, token }, { cents: 18_000 }, { cents: 18_000, token: 5 }]) expect((await send("POST", "/charity-line/stop", body)).status).toBe(400);
  // Cents past what a number holds exactly are refused as cents, not compared.
  const huge = await send("POST", "/charity-line/stop", { cents: 2 ** 53, token });
  expect((await huge.json()).error).toBe("Send cents, the amount a month the Charity line was offered to stop at, as a whole number above zero.");
  const moved = await send("POST", "/charity-line/stop", { cents: 17_000, token });
  expect(moved.status).toBe(400);
  expect((await moved.json()).error).toBe("Your Charity line changed since this was shown, so nothing was changed. Look at it again, then try once more.");
  expect(everything()).toEqual(before);
  // A later year changed since it was shown, though this month's amount did not: refused too.
  repo.setBudgetLine({ planId: "p2029", planningCategory: "Charity", period: "2029-08", amountCents: 7_500 });
  const later = await send("POST", "/charity-line/stop", { cents: 18_000, token });
  expect(later.status).toBe(400);
  expect((await later.json()).error).toBe("Your Charity line changed since this was shown, so nothing was changed. Look at it again, then try once more.");
  expect(repo.getBudgetLines("p2029")).toContainEqual(expect.objectContaining({ planningCategory: "Charity", period: "2029-08", amountCents: 7_500 }));
  repo.setBudgetLine({ planId: "p2029", planningCategory: "Charity", period: "2029-08", amountCents: 7_000 });
  expect(everything()).toEqual(before);

  const res = await send("POST", "/charity-line/stop", { cents: 18_000, token });
  expect(res.status).toBe(200);
  const answer = await res.json();
  expect(answer.stopped).toEqual(shown.stop);
  // The goal is kept and still adds $40 a month; the big month still counts.
  expect(answer.still).toEqual({ goals: { cents: 4_000, fromMonth: "2026-11" }, bigMonths: 1 });

  const y2026 = await read("2026");
  // Finished months keep their budget: $180 in September, $400 in March.
  expect(at(y2026, "Charity", "2026-09")).toBe(18_000);
  expect(at(y2026, "Charity", "2026-03")).toBe(40_000);
  // From this month on: nothing of its own, the goal's $40 from November.
  expect(at(y2026, "Charity", "2026-10")).toBe(0);
  expect(at(y2026, "Charity", "2026-11")).toBe(4_000);
  expect(at(y2026, "Charity", "2026-12")).toBe(4_000);
  expect(repo.getBudgetLines("p2026").filter((l) => l.planningCategory === "Charity" && l.period !== null).map((l) => l.period)).toEqual(["2026-03"]);
  expect(repo.listBudgetChanges("p2026").filter((c) => c.reason === "goal")).toHaveLength(1);
  // Next year and 2029 (past the Forecast) plan nothing; the finished year is untouched.
  expect(at(await read("2027"), "Charity", "2027-05")).toBe(0);
  expect(at(await read("2029"), "Charity", "2029-08")).toBe(0);
  expect(repo.getBudgetLines("p2025")).toEqual(before[0].lines);
  expect(repo.listBigMonths("p2027")).toEqual(before[2].big);
  // Other lines untouched in every year.
  for (const [i, y] of years.entries()) expect(repo.getBudgetLines(`p${y}`).filter((l) => l.planningCategory !== "Charity")).toEqual(before[i].lines.filter((l) => l.planningCategory !== "Charity"));
  // Nothing is left to stop.
  expect((await (await send("GET", "/charity-line")).json()).stop).toBeNull();
});

test("a failure in a later year undoes the earlier years' writes: all or nothing", async () => {
  repo.changeLineFrom("p2026", "Charity", "2026-10", 15_000);
  repo.setBudgetLine({ planId: "p2027", planningCategory: "Charity", period: null, amountCents: 9_000 });
  repo.setBudgetLine({ planId: "p2029", planningCategory: "Charity", period: null, amountCents: 8_000 });
  const before = everything();
  const { budgetChangeService } = await import("../../server/services/budgetChangeService.js");
  const s = budgetChangeService();
  expect(s.charityLine().stop!.years.map((y) => y.planId)).toEqual(["p2026", "p2027", "p2029"]);
  const real = repo.setLineEveryMonth.bind(repo);
  const spy = vi.spyOn(repo, "setLineEveryMonth").mockImplementation((planId, line, cents) => {
    if (planId === "p2029") throw new Error("Invented disk failure");
    return real(planId, line, cents);
  });
  try {
    expect(() => s.stopCharityLine({ cents: 15_000, token: s.charityLine().stop!.token })).toThrow("Invented disk failure");
    // 2026 and 2027 were written before 2029 failed; all of it is undone.
    expect(spy.mock.calls.map((c) => c[0])).toEqual(["p2027", "p2029"]);
  } finally {
    spy.mockRestore();
  }
  expect(everything()).toEqual(before);
  expect(s.charityLine().stop!.cents).toBe(15_000);
});

test("a write that silently does nothing is caught by the read-back, and every year's writes are undone", async () => {
  const before = everything();
  const { budgetChangeService } = await import("../../server/services/budgetChangeService.js");
  const s = budgetChangeService();
  const { stop } = s.charityLine();
  expect(stop!.years.map((y) => y.planId)).toEqual(["p2026", "p2027", "p2029"]);
  // 2029's write reports success but changes nothing.
  const real = repo.setLineEveryMonth.bind(repo);
  const spy = vi.spyOn(repo, "setLineEveryMonth").mockImplementation((planId, line, cents) => planId === "p2029" ? undefined as never : real(planId, line, cents));
  try {
    expect(() => s.stopCharityLine({ cents: stop!.cents, token: stop!.token })).toThrow("Could not stop the Charity line, so nothing was changed.");
    expect(spy.mock.calls.map((c) => c[0])).toEqual(["p2027", "p2029"]);
  } finally {
    spy.mockRestore();
  }
  expect(everything()).toEqual(before);
});

test("a saved change hidden behind a one-month amount, edited after the line was shown, makes the stop refuse and nothing changes", async () => {
  // Next year: $100 a month from December, hidden that month by a one-month $50.
  repo.changeLineFrom("p2027", "Charity", "2027-12", 10_000);
  repo.setBudgetLine({ planId: "p2027", planningCategory: "Charity", period: "2027-12", amountCents: 5_000 });
  const shown = await (await send("GET", "/charity-line")).json();
  // The hidden $100 becomes $200: no month reads differently, since December still reads $50.
  repo.changeLineFrom("p2027", "Charity", "2027-12", 20_000);
  const before = everything();
  const res = await send("POST", "/charity-line/stop", { cents: shown.stop.cents, token: shown.stop.token });
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe("Your Charity line changed since this was shown, so nothing was changed. Look at it again, then try once more.");
  expect(everything()).toEqual(before);
  expect(repo.listBudgetChanges("p2027")).toContainEqual(expect.objectContaining({ planningCategory: "Charity", fromMonth: "2027-12", amountCents: 20_000 }));
});
