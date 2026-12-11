// src/data/expected-charges.store.ts -- the expected_charges table (migration 0204): monthly charges the
// household expects but has not paid yet. Removing one archives it; every change adds a change_log row.
import type Database from "better-sqlite3";
import type { ExpectedCharge, ExpectedChargeFields } from "../domain/expected-charges.js";

export function expectedChargesStore(db: Database.Database, now: () => Date = () => new Date()) {
  const columns = `SELECT id, label, amount_cents AS amountCents, planning_category AS planningCategory, account_id AS accountId,
    day_of_month AS dayOfMonth, start_month AS startMonth, created_at AS createdAt, archived_at AS archivedAt FROM expected_charges`;
  const timestamp = () => now().toISOString();

  function log(id: number, field: string, before: unknown, after: unknown) {
    db.prepare(`INSERT INTO change_log (entity_type, entity_id, field, old_value, new_value, timestamp, actor)
      VALUES ('expected_charge', ?, ?, ?, ?, ?, 'app')`).run(String(id), field,
      before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), timestamp());
  }
  function get(id: number): ExpectedCharge | null {
    return db.prepare<[number], ExpectedCharge>(columns + " WHERE id=?").get(id) ?? null;
  }

  return {
    transaction<T>(body: () => T): T {
      return db.transaction(body).immediate();
    },
    get,
    /** Active charges, oldest first; with `withArchived`, removed ones too. */
    list(withArchived = false): ExpectedCharge[] {
      return db.prepare<[], ExpectedCharge>(columns + (withArchived ? "" : " WHERE archived_at IS NULL") + " ORDER BY id").all();
    },
    add(fields: ExpectedChargeFields): ExpectedCharge {
      const at = timestamp();
      const { lastInsertRowid } = db.prepare(`INSERT INTO expected_charges
        (label, amount_cents, planning_category, account_id, day_of_month, start_month, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(fields.label, fields.amountCents, fields.planningCategory, fields.accountId, fields.dayOfMonth, fields.startMonth, at);
      const id = Number(lastInsertRowid);
      log(id, "created", null, fields);
      return get(id)!;
    },
    update(id: number, fields: ExpectedChargeFields): ExpectedCharge {
      const before = get(id);
      db.prepare(`UPDATE expected_charges SET label=?, amount_cents=?, planning_category=?, account_id=?, day_of_month=?, start_month=?
        WHERE id=?`).run(fields.label, fields.amountCents, fields.planningCategory, fields.accountId, fields.dayOfMonth, fields.startMonth, id);
      if (before) {
        const { id: _id, createdAt: _c, archivedAt: _a, ...old } = before;
        log(id, "changed", old, fields);
      }
      return get(id)!;
    },
    archive(id: number): void {
      db.prepare("UPDATE expected_charges SET archived_at=? WHERE id=? AND archived_at IS NULL").run(timestamp(), id);
      log(id, "removed", null, null);
    },
  };
}
