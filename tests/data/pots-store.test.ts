// tests/data/pots-store.test.ts
//
// The tables for pots beyond the charity pot (migrations/0203_pots.sql) and their store. Every
// database here is in memory; the values are invented.
import { expect, test } from "vitest";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { dumpSchema } from "../../scripts/schema-dump";
import { applyMigrations } from "../../src/data/migrate.node";
import { potsStore } from "../../src/data/pots.store";

const POTS_SQL = new URL("../../migrations/0203_pots.sql", import.meta.url);

function freshDb(): Database.Database {
  const db = new Database(":memory:");
  applyMigrations(db);
  return db;
}

const pot = { id: "hsa", kind: "health", name: "HSA", on: false, startMonth: "2026-01", settings: { categories: ["Medical", "Dental"] } };

test("the pots migration creates its tables on a fresh database", () => {
  const db = freshDb();
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").pluck().all();
    expect(tables).toEqual(expect.arrayContaining(["pots", "pot_accounts", "pot_year_limits", "pot_marks"]));
  } finally { db.close(); }
});

test("applying the migrations again changes nothing", () => {
  const db = freshDb();
  try {
    const schema = dumpSchema(db);
    const count = db.prepare("SELECT COUNT(*) FROM _migrations").pluck().get();
    applyMigrations(db);
    expect(dumpSchema(db)).toBe(schema);
    expect(db.prepare("SELECT COUNT(*) FROM _migrations").pluck().get()).toBe(count);
  } finally { db.close(); }
});

test("the pots migration's own SQL can run again", () => {
  // applyMigrations skips a recorded file, so the test above never runs this file twice. This one does.
  const db = freshDb();
  try {
    const sql = readFileSync(POTS_SQL, "utf8");
    const schema = dumpSchema(db);
    expect(() => db.exec(sql)).not.toThrow();
    expect(() => db.exec(sql)).not.toThrow();
    expect(dumpSchema(db)).toBe(schema);
  } finally { db.close(); }
});

test("the charity pot's stored form is untouched", () => {
  const db = freshDb();
  try {
    expect(db.prepare("SELECT name FROM pragma_table_info('accounts')").pluck().all()).toContain("maaser_pot");
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='maaser_marks'").pluck().get()).toBe("maaser_marks");
    expect(db.prepare("SELECT COUNT(*) FROM pots").pluck().get()).toBe(0);
  } finally { db.close(); }
});

test("pots, their accounts, limits and marks read back as they were saved", () => {
  const db = freshDb();
  try {
    db.pragma("foreign_keys = ON");
    const s = potsStore(db);
    s.savePot(pot, "t0");
    expect(s.getPot("hsa")).toEqual({ ...pot, updatedAt: "t0" });
    expect(s.getPot("nope")).toBeNull();

    s.setCurrentPotAccount("hsa", "a", "t1");
    s.setCurrentPotAccount("hsa", "b", "t2");
    expect(s.potAccounts("hsa")).toEqual([
      { potId: "hsa", accountId: "a", current: false, addedAt: "t1" },
      { potId: "hsa", accountId: "b", current: true, addedAt: "t2" },
    ]);
    s.setCurrentPotAccount("hsa", "a", "t3");
    expect(s.potAccounts("hsa")).toEqual([
      { potId: "hsa", accountId: "a", current: true, addedAt: "t1" },
      { potId: "hsa", accountId: "b", current: false, addedAt: "t2" },
    ]);
    s.setCurrentPotAccount("hsa", null, "t4");
    expect(s.potAccounts("hsa").map((r) => [r.accountId, r.current])).toEqual([["a", false], ["b", false]]);
    s.forgetPotAccount("hsa", "b");
    expect(s.potAccounts("hsa").map((r) => r.accountId)).toEqual(["a"]);
    s.setCurrentPotAccount("hsa", "a", "t5");
    expect(() => s.forgetPotAccount("hsa", "a")).toThrow();

    s.setYearLimit({ potId: "hsa", year: 2026, limitCents: 400000, confirmed: false });
    s.setYearLimit({ potId: "hsa", year: 2026, limitCents: 410000, confirmed: true });
    s.setYearLimit({ potId: "hsa", year: 2025, limitCents: 380000, confirmed: true });
    expect(s.yearLimits("hsa")).toEqual([
      { potId: "hsa", year: 2025, limitCents: 380000, confirmed: true },
      { potId: "hsa", year: 2026, limitCents: 410000, confirmed: true },
    ]);

    s.setPotMark({ potId: "hsa", sourceTransactionId: "row-1", kind: "not_hsa" }, "t6");
    expect(s.potMarks("hsa")).toEqual([{ potId: "hsa", sourceTransactionId: "row-1", kind: "not_hsa", updatedAt: "t6" }]);
    s.deletePotMark("hsa", "row-1");
    expect(s.potMarks("hsa")).toEqual([]);

    s.setPotMark({ potId: "hsa", sourceTransactionId: "row-2", kind: "not_hsa" }, "t7");
    db.prepare("DELETE FROM pots WHERE id='hsa'").run();
    expect(s.potAccounts("hsa")).toEqual([]);
    expect(s.yearLimits("hsa")).toEqual([]);
    expect(s.potMarks("hsa")).toEqual([]);
  } finally { db.close(); }
});

test("settings that do not parse read as an empty object", () => {
  const db = freshDb();
  try {
    db.prepare(`INSERT INTO pots (id, kind, name, "on", start_month, settings, updated_at) VALUES ('x', 'health', 'X', 1, NULL, 'not json', 't')`).run();
    expect(potsStore(db).getPot("x")).toEqual({ id: "x", kind: "health", name: "X", on: true, startMonth: null, settings: {}, updatedAt: "t" });
  } finally { db.close(); }
});

test("a limit below zero is refused by the database", () => {
  const db = freshDb();
  try {
    const s = potsStore(db);
    s.savePot(pot, "t0");
    expect(() => s.setYearLimit({ potId: "hsa", year: 2026, limitCents: -1, confirmed: true })).toThrow();
  } finally { db.close(); }
});

test("saving a pot again keeps everything under it", () => {
  const db = freshDb();
  try {
    db.pragma("foreign_keys = ON");
    const s = potsStore(db);
    s.savePot(pot, "t0");
    s.setCurrentPotAccount("hsa", "a", "t1");
    s.setCurrentPotAccount("hsa", "b", "t2");
    s.setYearLimit({ potId: "hsa", year: 2026, limitCents: 400000, confirmed: true });
    s.setPotMark({ potId: "hsa", sourceTransactionId: "row-1", kind: "not_hsa" }, "t3");
    const accounts = s.potAccounts("hsa");
    const limits = s.yearLimits("hsa");
    const marks = s.potMarks("hsa");

    s.savePot({ ...pot, name: "Health savings", on: true }, "t4");
    expect(s.getPot("hsa")).toMatchObject({ name: "Health savings", on: true, updatedAt: "t4" });
    expect(s.potAccounts("hsa")).toEqual(accounts);
    expect(s.yearLimits("hsa")).toEqual(limits);
    expect(s.potMarks("hsa")).toEqual(marks);

    s.setYearLimit({ potId: "hsa", year: 2026, limitCents: 415000, confirmed: false });
    s.setPotMark({ potId: "hsa", sourceTransactionId: "row-1", kind: "not_hsa" }, "t5");
    expect(s.yearLimits("hsa")).toEqual([{ potId: "hsa", year: 2026, limitCents: 415000, confirmed: false }]);
    expect(s.potMarks("hsa")).toEqual([{ potId: "hsa", sourceTransactionId: "row-1", kind: "not_hsa", updatedAt: "t5" }]);
  } finally { db.close(); }
});

test("switching on and choosing the account is one save", () => {
  const db = freshDb();
  try {
    db.pragma("foreign_keys = ON");
    const s = potsStore(db);
    s.savePot(pot, "t0");
    s.setCurrentPotAccount("hsa", "a", "t1");
    db.exec(`CREATE TRIGGER refuse_b BEFORE INSERT ON pot_accounts WHEN NEW.account_id = 'b' BEGIN SELECT RAISE(ABORT, 'no'); END`);
    expect(() => s.savePotWithCurrentAccount({ ...pot, on: true }, "b", "t2")).toThrow();
    expect(s.getPot("hsa")).toMatchObject({ on: false, updatedAt: "t0" });
    expect(s.potAccounts("hsa")).toEqual([{ potId: "hsa", accountId: "a", current: true, addedAt: "t1" }]);

    db.exec("DROP TRIGGER refuse_b");
    s.savePotWithCurrentAccount({ ...pot, on: true }, "b", "t2");
    expect(s.getPot("hsa")).toMatchObject({ on: true, updatedAt: "t2" });
    expect(s.potAccounts("hsa")).toEqual([
      { potId: "hsa", accountId: "a", current: false, addedAt: "t1" },
      { potId: "hsa", accountId: "b", current: true, addedAt: "t2" },
    ]);
  } finally { db.close(); }
});
