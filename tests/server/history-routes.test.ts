// The two reads of the change history: a page of lines with its filters, and who added and last changed
// each goal and what-if. Neither answer holds a sign-in address. Invented values.
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { HistoryEntry, HistoryKind, Who } from "../../src/domain/history.js";

const ME = "alex@example.net", SAM = "sam@example.net", PHONE = "100.64.0.7";
const SETTINGS = { SKALLARY_ALLOWED_DEVICES: PHONE, SKALLARY_SIGN_IN_ME: ME, SKALLARY_SIGN_IN_PARTNER: SAM };
const savedEnv = { ...process.env };

let repo: import("../../src/data/repo.node.js").NodeRepository;
let store: ReturnType<typeof import("../../src/data/history.store.js").historyStore>;
let server: Server | undefined;
let base: string;

beforeEach(async () => {
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-history-routes-"));
  delete process.env.SKALLARY_ALLOWED_HOSTS;
  Object.assign(process.env, SETTINGS);
  repo = (await import("../../server/db/openDb.js")).openRepo();
  store = (await import("../../src/data/history.store.js")).historyStore(repo.connection());
  const { buildApp } = await import("../../server/app.js");
  const app = buildApp();
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}/api`;
});
afterEach(async () => {
  const open = server!;
  server = undefined;
  open.closeAllConnections();
  await new Promise<void>((resolve) => open.close(() => resolve()));
});
afterAll(() => {
  process.env = savedEnv;
});

const entry = (thingId: string, kind: HistoryKind = "goal"): HistoryEntry =>
  ({ kind, verb: "added", thingId, thingName: null, said: `Added ${thingId}`, oldValue: null, newValue: null });
const write = (who: Who, ...entries: HistoryEntry[]) => store.write(who, entries);
const get = async (path: string) => {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json() };
};
const saids = (body: { lines: { said: string }[] }) => body.lines.map((l) => l.said);

describe("GET /history", () => {
  test("the newest 100 lines, then the ones before a line", async () => {
    write("me", ...Array.from({ length: 101 }, (_, i) => entry(`n${i}`)));
    const first = (await get("/history")).body;
    expect(first.lines).toHaveLength(100);
    expect(first.more).toBe(true);
    expect(first.lines[0].said).toBe("Added n100");
    const older = (await get(`/history?before=${first.lines.at(-1).id}`)).body;
    expect(saids(older)).toEqual(["Added n0"]);
    expect(older.more).toBe(false);
  });

  test("filters by person and by kind, and names everyone who has a line", async () => {
    write("me", entry("a", "goal"));
    write("partner", entry("b", "budget"));
    write("app", entry("c", "goal"));
    write("auto", entry("d", "account"));
    expect(saids((await get("/history?who=partner")).body)).toEqual(["Added b"]);
    expect(saids((await get("/history?who=me,app")).body)).toEqual(["Added c", "Added a"]);
    expect(saids((await get("/history?kind=goal")).body)).toEqual(["Added c", "Added a"]);
    expect(saids((await get("/history?who=me&kind=goal")).body)).toEqual(["Added a"]);
    expect([...(await get("/history?who=partner")).body.people].sort()).toEqual(["app", "auto", "me", "partner"]);
  });

  test("carries the household's two names as they are now, and the last missed time", async () => {
    expect((await get("/history")).body).toMatchObject({ household: null, missedAt: null });
    repo.setSetting("household", JSON.stringify({ youName: "Alex", partnerName: "Sam", other: "private" }));
    repo.setSetting("history_missed_at", "2026-03-04T12:00:00.000Z");
    const body = (await get("/history")).body;
    expect(body.household).toEqual({ youName: "Alex", partnerName: "Sam" });
    expect(body.missedAt).toBe("2026-03-04T12:00:00.000Z");
    repo.setSetting("household", JSON.stringify({ youName: "Alexis", partnerName: null }));
    expect((await get("/history")).body.household).toEqual({ youName: "Alexis", partnerName: null });
  });

  test.each([
    ["who=", "person"], ["who=nobody", "person"], ["who=me,me", "person"], ["who=me,", "person"], ["who=me&who=app", "person"],
    ["kind=", "kind"], ["kind=money", "kind"], ["kind=toString", "kind"], ["kind=goal&kind=budget", "kind"],
    ["before=", "place"], ["before=0", "place"], ["before=-1", "place"], ["before=1.5", "place"], ["before=abc", "place"], ["before=1&before=2", "place"],
  ])("refuses %s", async (query, what) => {
    const { status, body } = await get(`/history?${query}`);
    expect(status).toBe(400);
    expect(body.error).toBe({
      person: "That is not a person in the history.",
      kind: "That is not a kind of change in the history.",
      place: "That is not a place to continue the history from.",
    }[what]);
  });
});

describe("GET /history/names", () => {
  test("who added and last changed each goal, and the household", async () => {
    repo.setSetting("household", JSON.stringify({ youName: "Alex", partnerName: "Sam" }));
    write("me", entry("trip"));
    write("partner", { ...entry("trip"), verb: "changed" });
    const { body } = await get("/history/names");
    expect(body.household).toEqual({ youName: "Alex", partnerName: "Sam" });
    expect(body.names["goal:trip"].added.who).toBe("me");
    expect(body.names["goal:trip"].changed.who).toBe("partner");
  });
});

test("neither answer holds a sign-in address", async () => {
  const added = await fetch(`${base}/goals`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": PHONE, "tailscale-user-login": ME },
    body: JSON.stringify({ id: "trip", name: "Invented trip", targetAmountCents: 300000 }),
  });
  expect(added.status).toBeLessThan(300);
  for (const path of ["/history", "/history/names"]) {
    const res = await fetch(base + path, { headers: { "x-forwarded-for": PHONE, "tailscale-user-login": ME } });
    const text = await res.text();
    expect(res.status, path).toBe(200);
    expect(text, path).toContain('"me"');
    expect(text, path).not.toContain("@");
    expect(text, path).not.toContain(ME);
    expect(text, path).not.toContain(SAM);
  }
});
