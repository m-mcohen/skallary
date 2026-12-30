// tests/data/expected-charges-store.test.ts -- migration 0204 builds expected_charges once (applying the
// migrations again changes nothing), and the store adds, changes and archives rows, logging each change.
import { expect, test } from "vitest";
import Database from "better-sqlite3";
import { dumpSchema } from "../../scripts/schema-dump";
import { applyMigrations } from "../../src/data/migrate.node";
import { expectedChargesStore } from "../../src/data/expected-charges.store";

const fields = { label: "Northgate Fitness", amountCents: 4500, planningCategory: "Memberships", accountId: null, dayOfMonth: 5, startMonth: "2027-01" };

test("a fresh database gets expected_charges, and applying the migrations again changes nothing", () => {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    expect(db.prepare("SELECT name FROM pragma_table_info('expected_charges')").pluck().all()).toEqual([
      "id", "label", "amount_cents", "planning_category", "account_id", "day_of_month", "start_month", "created_at", "archived_at",
    ]);
    expect(db.prepare("SELECT 1 FROM _migrations WHERE name='0204_expected_charges.sql'").get()).toBeTruthy();
    const before = dumpSchema(db);
    applyMigrations(db);
    expect(dumpSchema(db)).toBe(before);
  } finally {
    db.close();
  }
});

test("the table refuses an amount of zero or a day past 31", () => {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    const insert = db.prepare("INSERT INTO expected_charges (label, amount_cents, planning_category, day_of_month, start_month, created_at) VALUES ('x', ?, 'Memberships', ?, '2027-01', 'x')");
    expect(() => insert.run(0, 5)).toThrow();
    expect(() => insert.run(100, 32)).toThrow();
  } finally {
    db.close();
  }
});

test("added, changed and removed charges read back, and each change is logged", () => {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    const s = expectedChargesStore(db, () => new Date("2026-12-11T12:00:00Z"));
    const added = s.add(fields);
    expect(added).toEqual({ id: added.id, ...fields, createdAt: "2026-12-11T12:00:00.000Z", archivedAt: null });
    expect(s.update(added.id, { ...fields, amountCents: 5000, accountId: "checking" })).toMatchObject({ amountCents: 5000, accountId: "checking" });
    s.archive(added.id);
    expect(s.list()).toEqual([]);
    expect(s.list(true)).toMatchObject([{ id: added.id, archivedAt: "2026-12-11T12:00:00.000Z" }]);
    expect(db.prepare("SELECT field FROM change_log WHERE entity_type='expected_charge' ORDER BY id").pluck().all()).toEqual(["created", "changed", "removed"]);
  } finally {
    db.close();
  }
});
