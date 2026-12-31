// tests/data/history-store.test.ts -- migration 0206 builds the history table, and the store adds lines,
// joins one person's quick repeat changes, and reads them back newest first.
import { afterEach, beforeEach, expect, test } from "vitest";
import Database from "better-sqlite3";
import { dumpSchema } from "../../scripts/schema-dump";
import { applyMigrations } from "../../src/data/migrate.node";
import { historyStore } from "../../src/data/history.store";
import type { HistoryEntry, HistoryLine, Who } from "../../src/domain/history";

const START = Date.UTC(2027, 0, 5, 12, 0);
const iso = (minutes: number) => new Date(START + minutes * 60_000).toISOString();

let db: Database.Database;
let minute: number;
let store: ReturnType<typeof historyStore>;

beforeEach(() => {
  db = new Database(":memory:");
  applyMigrations(db);
  minute = 0;
  store = historyStore(db, () => new Date(START + minute * 60_000));
});
afterEach(() => db.close());

const entry = (over: Partial<HistoryEntry> = {}): HistoryEntry => ({ kind: "budget", verb: "changed", thingId: "x", thingName: "Groceries", said: "Changed the Groceries budget", oldValue: null, newValue: null, ...over });
function writeAt(at: number, who: Who, over: Partial<HistoryEntry> = {}) {
  minute = at;
  store.write(who, [entry(over)]);
}
const line = (id: number, at: number, who: Who, over: Partial<HistoryEntry> = {}): HistoryLine => ({ ...entry(over), id, at: iso(at), who });
const all = () => store.list({}).lines;

test("changes by one person to one thing within 10 minutes are one line", () => {
  writeAt(0, "me", { oldValue: "$600", newValue: "$620" });
  writeAt(9, "me", { oldValue: "$620", newValue: "$650", thingName: "Food" });
  expect(all()).toEqual([line(2, 9, "me", { oldValue: "$600", newValue: "$650", thingName: "Food" })]);
});

test("changes told in different words stay two lines, whichever comes first", () => {
  const goal = { kind: "goal", thingId: "1", said: 'Changed the goal "Trip"' } as const;
  const accounts = { kind: "goal", thingId: "1", said: 'Changed the accounts for the goal "Trip"' } as const;
  writeAt(0, "me", goal);
  writeAt(1, "me", accounts);
  expect(all()).toEqual([line(2, 1, "me", accounts), line(1, 0, "me", goal)]);
  db.prepare("DELETE FROM history").run();
  writeAt(2, "me", accounts);
  writeAt(3, "me", goal);
  expect(all()).toEqual([line(4, 3, "me", goal), line(3, 2, "me", accounts)]);
});

test("a change exactly 10 minutes after the first still joins it", () => {
  writeAt(0, "me", { oldValue: "$600", newValue: "$620" });
  writeAt(10, "me", { oldValue: "$620", newValue: "$650" });
  expect(all()).toEqual([line(2, 10, "me", { oldValue: "$600", newValue: "$650" })]);
});

test("the ten minutes run from the first change", () => {
  writeAt(0, "me", { oldValue: "$600", newValue: "$620" });
  writeAt(9, "me", { oldValue: "$620", newValue: "$650" });
  writeAt(11, "me", { oldValue: "$650", newValue: "$700" });
  expect(all()).toEqual([
    line(3, 11, "me", { oldValue: "$650", newValue: "$700" }),
    line(2, 9, "me", { oldValue: "$600", newValue: "$650" }),
  ]);
});

test("someone else's change in between starts a new line", () => {
  writeAt(0, "me");
  writeAt(1, "partner");
  writeAt(2, "me");
  expect(all()).toEqual([line(3, 2, "me"), line(2, 1, "partner"), line(1, 0, "me")]);
});

test("a line that starts later than now is never joined, since the clock moved back", () => {
  writeAt(5, "me", { oldValue: "$600", newValue: "$620" });
  writeAt(3, "me", { oldValue: "$620", newValue: "$650" });
  expect(all()).toEqual([
    line(2, 3, "me", { oldValue: "$620", newValue: "$650" }),
    line(1, 5, "me", { oldValue: "$600", newValue: "$620" }),
  ]);
});

test("changes by someone not recognized are never joined, since they may be two people", () => {
  writeAt(0, "unknown");
  writeAt(1, "unknown");
  expect(all()).toEqual([line(2, 1, "unknown"), line(1, 0, "unknown")]);
});

test("another thing's line in between does not stop the join", () => {
  writeAt(0, "me", { newValue: "$620" });
  writeAt(1, "me", { thingId: "y" });
  writeAt(2, "me", { kind: "goal" });
  writeAt(3, "me", { newValue: "$650" });
  expect(all()).toEqual([
    line(4, 3, "me", { newValue: "$650" }),
    line(3, 2, "me", { kind: "goal" }),
    line(2, 1, "me", { thingId: "y" }),
  ]);
});

test("adding, deleting, filing and other steps are never joined", () => {
  const verbs = ["added", "deleted", "filed", "did"] as const;
  verbs.forEach((verb, i) => {
    writeAt(i * 2, "me", { verb, thingId: verb });
    writeAt(i * 2 + 1, "me", { verb, thingId: verb });
  });
  expect(all()).toEqual([...verbs].flatMap((verb, i) => [
    line(i * 2 + 1, i * 2, "me", { verb, thingId: verb }),
    line(i * 2 + 2, i * 2 + 1, "me", { verb, thingId: verb }),
  ]).reverse());
});

test("a change does not join an added line, and an added line does not join a change", () => {
  writeAt(0, "me", { verb: "added" });
  writeAt(1, "me");
  writeAt(2, "me", { verb: "did" });
  writeAt(3, "me");
  expect(all()).toEqual([line(4, 3, "me"), line(3, 2, "me", { verb: "did" }), line(2, 1, "me"), line(1, 0, "me", { verb: "added" })]);
});

test("a later edit without values keeps the earlier ones", () => {
  writeAt(0, "me", { oldValue: "$600", newValue: "$650" });
  writeAt(1, "me");
  expect(all()).toEqual([line(2, 1, "me", { oldValue: "$600", newValue: "$650" })]);
});

test("values that arrive after an edit without any are kept, and a later removal keeps the first old value", () => {
  writeAt(0, "me");
  writeAt(1, "me", { oldValue: "$600", newValue: "$650" });
  expect(all()).toEqual([line(2, 1, "me", { oldValue: "$600", newValue: "$650" })]);
  writeAt(2, "me", { oldValue: "$650" });
  expect(all()).toEqual([line(3, 2, "me", { oldValue: "$600" })]);
});

test("one write of several entries is all or nothing", () => {
  expect(() => store.write("me", [entry(), entry({ thingId: "y", said: null as unknown as string })])).toThrow();
  expect(all()).toEqual([]);
});

test("100 lines, then older ones, with none missed or repeated", () => {
  store.write("me", Array.from({ length: 101 }, (_, i) => entry({ verb: "added", thingId: String(i) })));
  const expected = Array.from({ length: 101 }, (_, i) => line(101 - i, 0, "me", { verb: "added", thingId: String(100 - i) }));
  const first = store.list({});
  expect(first).toEqual({ lines: expected.slice(0, 100), more: true });
  expect(store.list({ beforeId: first.lines[99].id })).toEqual({ lines: expected.slice(100), more: false });
  expect(store.list({ limit: 101 })).toEqual({ lines: expected, more: false });
});

test("filters by person and by kind", () => {
  writeAt(0, "me");
  writeAt(1, "partner", { kind: "goal" });
  writeAt(2, "app", { kind: "goal", thingId: "y" });
  const [app, partner, me] = [line(3, 2, "app", { kind: "goal", thingId: "y" }), line(2, 1, "partner", { kind: "goal" }), line(1, 0, "me")];
  expect(all()).toEqual([app, partner, me]);
  expect(store.list({ who: ["me", "app"] }).lines).toEqual([app, me]);
  expect(store.list({ kind: "goal" }).lines).toEqual([app, partner]);
  expect(store.list({ kind: "goal", who: ["partner"] }).lines).toEqual([partner]);
  expect(store.people()).toEqual(["app", "me", "partner"]);
});

test("names gives who added and who last changed a goal", () => {
  writeAt(0, "me", { kind: "goal", thingId: "1", verb: "added" });
  writeAt(1, "partner", { kind: "goal", thingId: "1" });
  writeAt(2, "me", { kind: "goal", thingId: "1", verb: "did" });
  writeAt(3, "partner", { kind: "goal", thingId: "1", verb: "deleted" });
  writeAt(4, "me", { kind: "what-if", thingId: "1", verb: "added" });
  writeAt(5, "partner", { kind: "what-if", thingId: "2" });
  writeAt(6, "me", { kind: "budget", thingId: "3", verb: "added" });
  // Goal 4 was changed, then added again under the same id: the change before it no longer counts.
  writeAt(7, "partner", { kind: "goal", thingId: "4" });
  writeAt(8, "me", { kind: "goal", thingId: "4", verb: "added" });
  writeAt(9, "me", { kind: "goal", thingId: "5", verb: "deleted" });
  expect(all()).toHaveLength(10);
  expect(store.names()).toEqual({
    "goal:1": { added: { who: "me", at: iso(0) }, changed: { who: "me", at: iso(2) } },
    "what-if:1": { added: { who: "me", at: iso(4) }, changed: null },
    "what-if:2": { added: null, changed: { who: "partner", at: iso(5) } },
    "goal:4": { added: { who: "me", at: iso(8) }, changed: null },
  });
});

test("the migration runs twice without change", () => {
  writeAt(0, "me");
  const before = dumpSchema(db);
  expect(db.prepare("SELECT 1 FROM _migrations WHERE name='0206_history.sql'").get()).toBeTruthy();
  applyMigrations(db);
  expect(dumpSchema(db)).toBe(before);
  expect(all()).toEqual([line(1, 0, "me")]);
});
