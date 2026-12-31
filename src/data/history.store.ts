// src/data/history.store.ts -- the history table (migration 0206). Lines are only added, or joined with the
// same person's change to the same thing, in the same words, just before; a join replaces the row, so id order stays time order.
import type Database from "better-sqlite3";
import {
  HISTORY_PAGE, MERGE_MINUTES,
  type AddedChanged, type HistoryEntry, type HistoryKind, type HistoryLine, type Who,
} from "../domain/history.js";

interface Newest {
  id: number; startedAt: string; who: Who; verb: string; said: string; oldValue: string | null; newValue: string | null;
}

export function historyStore(db: Database.Database, now: () => Date = () => new Date()) {
  function add(who: Who, entry: HistoryEntry, time: Date) {
    const at = time.toISOString();
    let startedAt = at;
    let { oldValue, newValue } = entry;
    const last = db.prepare<[string, string], Newest>(`SELECT id, started_at AS startedAt, who, verb, said, old_value AS oldValue,
      new_value AS newValue FROM history WHERE kind=? AND thing_id=? ORDER BY id DESC LIMIT 1`).get(entry.kind, entry.thingId);
    // A line from later than now means the clock moved back. Two "unknown" lines may be two people.
    const since = last ? time.getTime() - Date.parse(last.startedAt) : NaN;
    if (entry.verb === "changed" && last?.verb === "changed" && last.said === entry.said && last.who === who && who !== "unknown"
      && since >= 0 && since <= MERGE_MINUTES * 60_000) {
      startedAt = last.startedAt;
      // The earlier values stand for where this run of changes began, and for where it is when this one names none.
      if (last.oldValue !== null || last.newValue !== null) {
        const named = oldValue !== null || newValue !== null;
        oldValue = last.oldValue;
        if (!named) newValue = last.newValue;
      }
      db.prepare("DELETE FROM history WHERE id=?").run(last.id);
    }
    db.prepare(`INSERT INTO history (started_at, at, who, verb, kind, thing_id, said, thing_name, old_value, new_value)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(startedAt, at, who, entry.verb, entry.kind, entry.thingId, entry.said, entry.thingName, oldValue, newValue);
  }

  return {
    write(who: Who, entries: HistoryEntry[]): void {
      db.transaction(() => {
        const time = now();
        for (const entry of entries) add(who, entry, time);
      }).immediate();
    },
    /** Newest first; `beforeId` gives the lines older than that one. */
    list(q: { who?: Who[]; kind?: HistoryKind; beforeId?: number; limit?: number }): { lines: HistoryLine[]; more: boolean } {
      const where: string[] = [];
      const values: (string | number)[] = [];
      if (q.who) {
        where.push(`who IN (${q.who.map(() => "?").join(", ")})`);
        values.push(...q.who);
      }
      if (q.kind) {
        where.push("kind=?");
        values.push(q.kind);
      }
      if (q.beforeId !== undefined) {
        where.push("id<?");
        values.push(q.beforeId);
      }
      const limit = q.limit ?? HISTORY_PAGE;
      const rows = db.prepare<(string | number)[], HistoryLine>(`SELECT id, at, who, kind, verb, thing_id AS thingId,
        thing_name AS thingName, said, old_value AS oldValue, new_value AS newValue FROM history
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`).all(...values, limit + 1);
      return { lines: rows.slice(0, limit), more: rows.length > limit };
    },
    /** Everyone who has a line. */
    people(): Who[] {
      return db.prepare<[], Who>("SELECT DISTINCT who FROM history ORDER BY who").pluck().all();
    },
    /** Who added and who last changed each goal and what-if, keyed "goal:<id>" or "what-if:<id>". */
    names(): Record<string, AddedChanged> {
      const rows = db.prepare<[], { key: string; verb: string; who: Who; at: string }>(`SELECT kind || ':' || thing_id AS key,
        verb, who, at FROM history WHERE kind IN ('goal', 'what-if') AND verb IN ('added', 'changed', 'did') ORDER BY id`).all();
      const out: Record<string, AddedChanged> = {};
      // Oldest first, so the newest wins; adding a thing forgets the changes before it.
      for (const { key, verb, who, at } of rows) {
        if (verb === "added") out[key] = { added: { who, at }, changed: null };
        else out[key] = { added: out[key]?.added ?? null, changed: { who, at } };
      }
      return out;
    },
  };
}
