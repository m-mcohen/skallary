// src/data/pots.store.ts -- reads and writes the tables for pots beyond the charity pot
// (migrations/0203_pots.sql). The charity pot keeps its own stored form and is not read here.
//
// Every write that may meet an existing row uses INSERT ... ON CONFLICT ... DO UPDATE. Never
// INSERT OR REPLACE: it deletes the old row first, and with ON DELETE CASCADE on the three child
// tables an ordinary settings save would wipe the pot's accounts, limits and marks.
import type Database from "better-sqlite3";

export interface StoredPot { id: string; kind: string; name: string; on: boolean; startMonth: string | null; settings: unknown; updatedAt: string }
export interface StoredYearLimit { potId: string; year: number; limitCents: number; confirmed: boolean }
export interface StoredPotMark { potId: string; sourceTransactionId: string; kind: string; updatedAt: string }
export interface StoredPotAccount { potId: string; accountId: string; current: boolean; addedAt: string }

type PotRow = Omit<StoredPot, "on" | "settings"> & { enabled: number; settings: string };

function settingsFrom(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function potsStore(db: Database.Database) {
  function transaction<T>(body: () => T): T {
    return db.transaction(body).immediate();
  }
  function getPot(id: string): StoredPot | null {
    const row = db.prepare<[string], PotRow>(`SELECT id, kind, name, "on" AS enabled, start_month AS startMonth, settings,
      updated_at AS updatedAt FROM pots WHERE id=?`).get(id);
    if (!row) return null;
    const { enabled, settings, ...rest } = row;
    return { ...rest, on: enabled === 1, settings: settingsFrom(settings) };
  }
  function savePot(pot: Omit<StoredPot, "updatedAt">, updatedAt: string): void {
    db.prepare(`INSERT INTO pots (id, kind, name, "on", start_month, settings, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, name=excluded.name, "on"=excluded."on",
      start_month=excluded.start_month, settings=excluded.settings, updated_at=excluded.updated_at`)
      .run(pot.id, pot.kind, pot.name, pot.on ? 1 : 0, pot.startMonth, JSON.stringify(pot.settings ?? {}), updatedAt);
  }
  function setCurrentPotAccount(potId: string, accountId: string | null, at: string): void {
    transaction(() => {
      db.prepare("UPDATE pot_accounts SET current=0 WHERE pot_id=?").run(potId);
      if (accountId === null) return;
      db.prepare(`INSERT INTO pot_accounts (pot_id, account_id, current, added_at) VALUES (?, ?, 1, ?)
        ON CONFLICT(pot_id, account_id) DO UPDATE SET current=1`).run(potId, accountId, at);
    });
  }
  return {
    getPot,
    savePot,
    /** One transaction: savePot, then setCurrentPotAccount. If either throws, neither is kept. */
    savePotWithCurrentAccount(pot: Omit<StoredPot, "updatedAt">, accountId: string | null, at: string): void {
      transaction(() => {
        savePot(pot, at);
        setCurrentPotAccount(pot.id, accountId, at);
      });
    },
    /** Every account that is or was the pot's, oldest first. */
    potAccounts(potId: string): StoredPotAccount[] {
      return db.prepare<[string], Omit<StoredPotAccount, "current"> & { current: number }>(`SELECT pot_id AS potId,
        account_id AS accountId, current, added_at AS addedAt FROM pot_accounts WHERE pot_id=? ORDER BY added_at, account_id`)
        .all(potId).map((r) => ({ ...r, current: r.current === 1 }));
    },
    /**
     * Every row of the pot gets current = 0. Then, unless accountId is null, the row for accountId is
     * inserted (added_at = at) or, if it already exists, set to current = 1 keeping its added_at.
     * It never deletes a row.
     */
    setCurrentPotAccount,
    /** Deletes one earlier row; throws on the current one. */
    forgetPotAccount(potId: string, accountId: string): void {
      transaction(() => {
        const current = db.prepare<[string, string], number>("SELECT current FROM pot_accounts WHERE pot_id=? AND account_id=?")
          .pluck().get(potId, accountId);
        if (current === 1) throw new Error("That account is the one in use now. Choose another account first.");
        db.prepare("DELETE FROM pot_accounts WHERE pot_id=? AND account_id=?").run(potId, accountId);
      });
    },
    /** Ordered by year. */
    yearLimits(potId: string): StoredYearLimit[] {
      return db.prepare<[string], Omit<StoredYearLimit, "confirmed"> & { confirmed: number }>(`SELECT pot_id AS potId, year,
        limit_cents AS limitCents, confirmed FROM pot_year_limits WHERE pot_id=? ORDER BY year`)
        .all(potId).map((r) => ({ ...r, confirmed: r.confirmed === 1 }));
    },
    setYearLimit(limit: StoredYearLimit): void {
      db.prepare(`INSERT INTO pot_year_limits (pot_id, year, limit_cents, confirmed) VALUES (?, ?, ?, ?)
        ON CONFLICT(pot_id, year) DO UPDATE SET limit_cents=excluded.limit_cents, confirmed=excluded.confirmed`)
        .run(limit.potId, limit.year, limit.limitCents, limit.confirmed ? 1 : 0);
    },
    potMarks(potId: string): StoredPotMark[] {
      return db.prepare<[string], StoredPotMark>(`SELECT pot_id AS potId, source_transaction_id AS sourceTransactionId, kind,
        updated_at AS updatedAt FROM pot_marks WHERE pot_id=? ORDER BY source_transaction_id`).all(potId);
    },
    setPotMark(mark: Omit<StoredPotMark, "updatedAt">, updatedAt: string): void {
      db.prepare(`INSERT INTO pot_marks (pot_id, source_transaction_id, kind, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(pot_id, source_transaction_id) DO UPDATE SET kind=excluded.kind, updated_at=excluded.updated_at`)
        .run(mark.potId, mark.sourceTransactionId, mark.kind, updatedAt);
    },
    deletePotMark(potId: string, sourceTransactionId: string): void {
      db.prepare("DELETE FROM pot_marks WHERE pot_id=? AND source_transaction_id=?").run(potId, sourceTransactionId);
    },
  };
}

export type PotsStore = ReturnType<typeof potsStore>;
