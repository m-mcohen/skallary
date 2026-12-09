// src/data/starter-category-renames.node.ts -- renames the two starter spending lines once,
// in a household's existing database: Gas to Gasoline, and Gas & Electric to Utilities.
// Only the exact old name is renamed, and only where the new name is not already in use
// anywhere: a pair that would collide is skipped whole (one plain note), so two lines are
// never combined and no amount ever moves. Bank wording (a transaction's own category, rule
// outputs, adjustment matches and destinations, the filing log) is never touched: the bank keeps sending "Gas", so a
// name-to-name mapping (Gas to Gasoline) files it under the new line on every later import.
// It runs once, at app start-up (server/db/openDb.ts), never when a repository opens.
import type Database from "better-sqlite3";
import { STARTER_RENAME_PAIRS } from "../domain/starter-rename-pairs";

export const STARTER_RENAMES_KEY = "starter_category_renames_v1";

const NOTE_IDS: Record<string, string> = { "Gas": "starter-rename-kept-gas", "Gas & Electric": "starter-rename-kept-gas-and-electric" };
export const STARTER_CATEGORY_RENAMES: readonly { from: string; to: string; noteId: string }[] =
  STARTER_RENAME_PAIRS.map((p) => ({ ...p, noteId: NOTE_IDS[p.from]! }));

/** Columns holding a planning category name that the rename changes. */
const RENAMED_COLUMNS: readonly [table: string, column: string][] = [
  ["category_mappings", "planning_category"],
  ["category_settings", "planning_category"],
  ["budget_lines", "planning_category"],
  ["budget_changes", "planning_category"],
  ["budget_big_months", "planning_category"],
  ["budget_month_notes", "planning_category"],
  ["scenario_expense_deltas", "planning_category"],
  ["scenario_line_overrides", "planning_category"],
  ["what_if_changes", "planning_category"],
  ["goals", "ongoing_budget_line"],
  ["wishlist_items", "planning_category"],
  ["yearly_bills", "planning_category"],
  ["budget_raises", "planning_category"],
  ["yearly_bill_shares", "planning_category"],
  ["yearly_bill_terms", "planning_category"],
];
/**
 * Bank wording: everything the figures read before the category mappings. A transaction's own
 * category, what a rule files it under, what an adjustment matches and where it sends a row, and
 * the filing log. Counted when looking for a clash, never changed: the mappings (a household's
 * own, or the Gas to Gasoline alias) carry it to the planning line, so no figure can move.
 */
const RAW_COLUMNS: readonly [string, string][] = [
  ["transactions", "source_category"],
  ["categorization_rules", "to_category"],
  ["transaction_adjustments", "match_category"],
  ["transaction_adjustments", "to_category"],
];
const LIFESTYLE_KEY = "lifestyle_groups";

interface Record_ { skipped: { from: string; to: string }[]; pendingNotes: { id: string; text: string }[] }

const q = (name: string) => '"' + name.replace(/"/g, '""') + '"';

function exists(db: Database.Database, table: string, column: string, name: string): boolean {
  return db.prepare(`SELECT 1 FROM ${q(table)} WHERE ${q(column)} = ? LIMIT 1`).get(name) !== undefined;
}

function groupsOf(db: Database.Database): { raw: unknown[]; present: boolean } {
  const value = db.prepare("SELECT value FROM app_settings WHERE key = ?").pluck().get(LIFESTYLE_KEY) as string | undefined;
  if (value === undefined) return { raw: [], present: false };
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? { raw: parsed, present: true } : { raw: [], present: false };
  } catch { return { raw: [], present: false }; }
}
const groupHas = (groups: unknown[], name: string) =>
  groups.some(g => Array.isArray((g as { categories?: unknown })?.categories) && ((g as { categories: unknown[] }).categories).includes(name));

function inUse(db: Database.Database, name: string, groups: unknown[], includeRaw: boolean): boolean {
  if (RENAMED_COLUMNS.some(([t, c]) => exists(db, t, c, name))) return true;
  if (groupHas(groups, name)) return true;
  return includeRaw && RAW_COLUMNS.some(([t, c]) => exists(db, t, c, name));
}

function readRecord(db: Database.Database): Record_ | null {
  const value = db.prepare("SELECT value FROM app_settings WHERE key = ?").pluck().get(STARTER_RENAMES_KEY) as string | undefined;
  if (value === undefined) return null;
  try {
    const r = JSON.parse(value);
    return { skipped: Array.isArray(r.skipped) ? r.skipped : [], pendingNotes: Array.isArray(r.pendingNotes) ? r.pendingNotes : [] };
  } catch { return { skipped: [], pendingNotes: [] }; }
}
function writeRecord(db: Database.Database, r: Record_): void {
  db.prepare("INSERT INTO app_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(STARTER_RENAMES_KEY, JSON.stringify(r));
}

/** Puts waiting notes on the newest plan, once one exists. */
function materializeNotes(db: Database.Database, r: Record_): Record_ {
  if (r.pendingNotes.length === 0) return r;
  const plan = db.prepare("SELECT id FROM plans ORDER BY start_date DESC, id DESC LIMIT 1").pluck().get() as string | undefined;
  if (plan === undefined) return r;
  const insert = db.prepare("INSERT OR IGNORE INTO budget_notes(id, plan_id, kind, text, status, monthly_cents, created_at) VALUES (?, ?, 'note', ?, NULL, NULL, ?)");
  const now = new Date().toISOString();
  for (const n of r.pendingNotes) insert.run(n.id, plan, n.text, now);
  return { ...r, pendingNotes: [] };
}

/**
 * Renames "Gas" to "Gasoline" and "Gas & Electric" to "Utilities" in every structured place a
 * category name is stored, in one transaction, once. A failed write leaves everything as it was
 * (and no completion record), so the next start-up tries again.
 */
export function applyStarterCategoryRenames(db: Database.Database): void {
  db.transaction(() => {
    const done = readRecord(db);
    if (done) {
      const next = materializeNotes(db, done);
      if (next !== done) writeRecord(db, next);
      return;
    }
    const record: Record_ = { skipped: [], pendingNotes: [] };
    for (const { from, to, noteId } of STARTER_CATEGORY_RENAMES) {
      const groups = groupsOf(db);
      const oldPresent = inUse(db, from, groups.raw, true);
      const newPresent = inUse(db, to, groups.raw, true);
      if (oldPresent && newPresent) {
        record.skipped.push({ from, to });
        record.pendingNotes.push({ id: noteId, text: `${from} was kept because ${to} already exists. No categories were combined.` });
        continue;
      }
      if (oldPresent) {
        for (const [table, column] of RENAMED_COLUMNS) {
          db.prepare(`UPDATE ${q(table)} SET ${q(column)} = ? WHERE ${q(column)} = ?`).run(to, from);
        }
        if (groups.present && groupHas(groups.raw, from)) {
          const renamed = groups.raw.map(g => {
            const group = g as { categories?: unknown };
            return Array.isArray(group?.categories) ? { ...(g as object), categories: group.categories.map(c => c === from ? to : c) } : g;
          });
          db.prepare("UPDATE app_settings SET value = ? WHERE key = ?").run(JSON.stringify(renamed), LIFESTYLE_KEY);
        }
      }
      // The bank keeps sending the old name: file it under the new line, unless the household
      // already chose where it goes.
      db.prepare("INSERT OR IGNORE INTO category_mappings(source_category, planning_category) VALUES (?, ?)").run(from, to);
    }
    writeRecord(db, materializeNotes(db, record));
  })();
}
