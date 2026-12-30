import { describe, expect, test } from "vitest";
import type Database from "better-sqlite3";
import { NodeRepository } from "../../src/data/repo.node";
import { applyStarterCategoryRenames, STARTER_RENAMES_KEY } from "../../src/data/starter-category-renames.node";
import { classify } from "../../src/domain/dedup";
import { prepareTransactions } from "../../src/domain/pipeline";
import { readHealthInput } from "../../src/data/health-input.node";
import { rollupMonthly } from "../../src/domain/rollups";
import type { Account, NormalizedTxn } from "../../src/domain/types";

// Invented household. Every table that stores a planning category name gets a "Gas" and a
// "Gas & Electric" row, so one rename covers them all.
function seed(db: Database.Database, opts: { plan?: boolean; groups?: boolean } = {}) {
  const run = (sql: string, ...args: unknown[]) => db.prepare(sql).run(...args);
  db.pragma("foreign_keys = OFF");
  run("INSERT INTO accounts(id,name) VALUES ('a1','Toy Box')");
  if (opts.plan !== false) {
    run("INSERT INTO plans VALUES ('p1','Toy year','2026-01-01','2026-12-31','2026-01-01')");
    run("INSERT INTO plans VALUES ('p0','Older year','2025-01-01','2025-12-31','2025-01-01')");
    for (const [i, name] of ["Gas", "Gas & Electric", "Water", "Groceries"].entries()) {
      for (const p of ["p1", "p0"]) run("INSERT INTO budget_lines(plan_id,planning_category,period,amount_cents) VALUES (?,?,'',?)", p, name, 10000 + i);
      run("INSERT INTO budget_changes(plan_id,planning_category,from_month,amount_cents,reason,created_at) VALUES ('p1',?,'2026-03',?,'changed','x')", name, 500 + i);
      run("INSERT INTO budget_big_months(plan_id,planning_category,month,label,amount_cents,created_at) VALUES ('p1',?,'2026-04','Big',?,'x')", name, 700 + i);
      run("INSERT INTO budget_month_notes VALUES ('p1',?,'2026-05','note','x')", name);
      run("INSERT INTO category_settings(planning_category,recurring,pinned) VALUES (?,1,0)", name);
      run("INSERT INTO yearly_bills(planning_category,label,payee_key,months,created_at) VALUES (?,'B','k','[1]','x')", name);
      run("INSERT INTO budget_raises(planning_category,label,amount_cents,when_kind,created_at) VALUES (?,'R',100,'once','x')", name);
      run("INSERT INTO wishlist_items(id,name,cost_cents,planning_category) VALUES (?,'W',900,?)", "w" + i, name);
      run("INSERT INTO goals(id,name,target_amount_cents,ongoing_budget_line) VALUES (?,'G',5000,?)", "g" + i, name);
    }
    run("INSERT INTO scenarios(id,plan_id,name,income_kind,created_at) VALUES ('s1','p1','S','current','x')");
    for (const name of ["Gas", "Gas & Electric"]) {
      run("INSERT INTO scenario_expense_deltas(scenario_id,planning_category,delta_cents) VALUES ('s1',?,300)", name);
      run("INSERT INTO scenario_line_overrides(scenario_id,planning_category,amount_cents,updated_at) VALUES ('s1',?,400,'x')", name);
      run("INSERT INTO what_if_changes(scenario_id,id,position,kind,label,planning_category,amount_cents,from_period) VALUES ('s1',?,0,'cost','L',?,250,'2026-06')", "c" + name.length, name);
    }
    run("INSERT INTO yearly_bill_shares(bill_id,plan_id,planning_category,cents,created_at) VALUES (1,'p1','Gas',100,'x')");
    run("INSERT INTO yearly_bill_terms(bill_id,from_year,planning_category,amount_cents,months,created_at) VALUES (1,2026,'Gas & Electric',100,'[1]','x')");
  }
  for (const [i, name] of ["Gas", "Gas & Electric", "Groceries"].entries()) {
    run("INSERT INTO transactions(source_transaction_id,account_id,date,amount_cents,source_category,first_seen_at,last_seen_at) VALUES (?,'a1','2026-03-01',?,?,'x','x')", "t" + i, -(2000 + i), name);
    run("INSERT INTO categorization_rules(to_category) VALUES (?)", name);
    run("INSERT INTO transaction_adjustments(match_kind,match_category,match_amount_cents,action,to_category) VALUES ('category',?,100,'recategorize',?)", name, name);
    run("INSERT INTO categorization_log(created_at,source_transaction_id,label,from_category,to_category) VALUES ('x','t1','L',?,?)", name, name);
  }
  run("INSERT INTO category_mappings VALUES ('Fuel','Gas')");
  if (opts.groups !== false) run("INSERT INTO app_settings VALUES ('lifestyle_groups', ?)", JSON.stringify([{ id: 1, name: "Housing", categories: ["Rent", "Gas & Electric"] }, { id: 2, name: "Cars", categories: ["Gas", "Parking"] }]));
}

const OLD = ["Gas", "Gas & Electric"];
const NEW = ["Gasoline", "Utilities"];
const tables = (db: Database.Database) => db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name <> '_migrations' ORDER BY name").pluck().all() as string[];
/** Every row of every table, with the new names written back as the old, minus what the rename itself adds. */
function dump(db: Database.Database, skip: string[] = ["budget_notes", "category_mappings"]) {
  const out: Record<string, string> = {};
  for (const t of tables(db).filter(n => !skip.includes(n))) {
    const back = (v: string) => v.replaceAll('"Gasoline"', '"Gas"').replaceAll('"Utilities"', '"Gas & Electric"');
    let rows = db.prepare(`SELECT * FROM "${t}"`).all() as Record<string, unknown>[];
    if (t === "app_settings") rows = rows.filter(r => r.key !== STARTER_RENAMES_KEY).map(r => ({ ...r, value: back(String(r.value)) }));
    out[t] = back(JSON.stringify(rows));
  }
  return out;
}
const fresh = () => new NodeRepository(":memory:").connection();
const count = (db: Database.Database, sql: string, ...a: unknown[]) => db.prepare(sql).pluck().get(...a) as number;
const notes = (db: Database.Database) => db.prepare("SELECT id, text FROM budget_notes ORDER BY id").all() as { id: string; text: string }[];
const names = (db: Database.Database) => new Set(["budget_lines", "budget_changes", "budget_big_months", "budget_month_notes", "category_settings", "yearly_bills", "budget_raises", "yearly_bill_shares", "yearly_bill_terms", "scenario_expense_deltas", "scenario_line_overrides", "what_if_changes", "wishlist_items", "category_mappings"]
  .flatMap(t => db.prepare(`SELECT ${"planning_category"} FROM ${t}`).pluck().all() as string[]));

describe("starter category rename", () => {
  test("renames both names everywhere a category is stored, leaving every amount and row alone", () => {
    const db = fresh(); seed(db);
    const before = dump(db);
    applyStarterCategoryRenames(db);
    expect(dump(db)).toEqual(before);
    const seen = names(db);
    for (const n of OLD) expect(seen.has(n)).toBe(false);
    for (const n of NEW) expect(seen.has(n)).toBe(true);
    expect(db.prepare("SELECT planning_category FROM category_mappings WHERE source_category='Fuel'").pluck().get()).toBe("Gasoline");
    expect(JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='lifestyle_groups'").pluck().get() as string)).toEqual([
      { id: 1, name: "Housing", categories: ["Rent", "Utilities"] }, { id: 2, name: "Cars", categories: ["Gasoline", "Parking"] }]);
    // Bank wording is never rewritten: a transaction's category, what a rule files it under, what an adjustment matches and where it sends a row, the filing log.
    expect(db.prepare("SELECT DISTINCT to_category FROM categorization_rules ORDER BY 1").pluck().all()).toEqual(["Gas", "Gas & Electric", "Groceries"]);
    expect(db.prepare("SELECT DISTINCT to_category FROM transaction_adjustments ORDER BY 1").pluck().all()).toEqual(["Gas", "Gas & Electric", "Groceries"]);
    expect(db.prepare("SELECT DISTINCT to_category FROM categorization_log ORDER BY 1").pluck().all()).toEqual(["Gas", "Gas & Electric", "Groceries"]);
    expect(db.prepare("SELECT DISTINCT source_category FROM transactions ORDER BY 1").pluck().all()).toEqual(["Gas", "Gas & Electric", "Groceries"]);
    expect(db.prepare("SELECT DISTINCT match_category FROM transaction_adjustments ORDER BY 1").pluck().all()).toEqual(["Gas", "Gas & Electric", "Groceries"]);
    expect(notes(db)).toEqual([]);
  });

  test("a fresh database gets the completion record and the two bank-name mappings, nothing else", () => {
    const db = fresh();
    applyStarterCategoryRenames(db);
    expect(count(db, "SELECT count(*) FROM app_settings WHERE key=?", STARTER_RENAMES_KEY)).toBe(1);
    expect(db.prepare("SELECT source_category, planning_category FROM category_mappings ORDER BY 1").all()).toEqual([
      { source_category: "Gas", planning_category: "Gasoline" }, { source_category: "Gas & Electric", planning_category: "Utilities" }]);
  });

  test("an already-renamed database keeps its lines", () => {
    const db = fresh();
    db.prepare("INSERT INTO plans VALUES ('p1','Y','2026-01-01','2026-12-31','x')").run();
    for (const n of NEW) db.prepare("INSERT INTO budget_lines(plan_id,planning_category,period,amount_cents) VALUES ('p1',?,'',1000)").run(n);
    applyStarterCategoryRenames(db);
    expect(db.prepare("SELECT planning_category FROM budget_lines ORDER BY 1").pluck().all()).toEqual(NEW);
    expect(notes(db)).toEqual([]);
  });

  test.each([["Gas", "Gasoline", 0], ["Gas & Electric", "Utilities", 1]] as const)("the %s pair is skipped whole when %s already exists, with one plain note and no merge", (old, now, i) => {
    const db = fresh(); seed(db);
    db.prepare("INSERT INTO budget_lines(plan_id,planning_category,period,amount_cents) VALUES ('p1',?,'',77)").run(now);
    const other = OLD[1 - i]!;
    applyStarterCategoryRenames(db);
    // The colliding pair keeps both of its lines; the other pair is still renamed.
    expect(count(db, "SELECT count(*) FROM budget_lines WHERE planning_category=? AND plan_id='p1'", old)).toBe(1);
    expect(count(db, "SELECT count(*) FROM budget_lines WHERE planning_category=? AND plan_id='p1'", now)).toBe(1);
    expect(count(db, "SELECT amount_cents FROM budget_lines WHERE planning_category=? AND plan_id='p1'", now)).toBe(77);
    expect(count(db, "SELECT count(*) FROM budget_lines WHERE planning_category=?", other)).toBe(0);
    expect(notes(db)).toEqual([{ id: i === 0 ? "starter-rename-kept-gas" : "starter-rename-kept-gas-and-electric", text: `${old} was kept because ${now} already exists. No categories were combined.` }]);
    expect(count(db, "SELECT count(*) FROM category_mappings WHERE source_category=?", old)).toBe(0);
  });

  test("a clash in a different place (a saved group, a rule) also skips the pair", () => {
    const db = fresh(); seed(db);
    db.prepare("INSERT INTO categorization_rules(to_category) VALUES ('Utilities')").run();
    applyStarterCategoryRenames(db);
    expect(count(db, "SELECT count(*) FROM budget_lines WHERE planning_category='Gas & Electric'")).toBe(2);
    expect(count(db, "SELECT count(*) FROM budget_lines WHERE planning_category='Utilities'")).toBe(0);
  });

  test("only the exact names change: other case, other wording and customized names stay", () => {
    const db = fresh();
    db.prepare("INSERT INTO plans VALUES ('p1','Y','2026-01-01','2026-12-31','x')").run();
    for (const n of ["gas", "Gas Station", "Gas & Electric Bill", "Fuel"]) db.prepare("INSERT INTO budget_lines(plan_id,planning_category,period,amount_cents) VALUES ('p1',?,'',1)").run(n);
    db.prepare("INSERT INTO category_mappings VALUES ('Gas','Fuel')").run();
    applyStarterCategoryRenames(db);
    expect(db.prepare("SELECT planning_category FROM budget_lines ORDER BY 1").pluck().all()).toEqual(["Fuel", "Gas & Electric Bill", "Gas Station", "gas"]);
    expect(db.prepare("SELECT planning_category FROM category_mappings WHERE source_category='Gas'").pluck().get()).toBe("Fuel");
  });

  test("the notes wait in the completion record until a plan exists, then appear once", () => {
    const db = fresh(); seed(db, { plan: false });
    db.prepare("INSERT INTO category_mappings VALUES ('Utilities','Utilities')").run();
    db.prepare("INSERT INTO categorization_rules(to_category) VALUES ('Utilities')").run();
    applyStarterCategoryRenames(db);
    expect(notes(db)).toEqual([]);
    expect(JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key=?").pluck().get(STARTER_RENAMES_KEY) as string).pendingNotes).toHaveLength(1);
    db.prepare("INSERT INTO plans VALUES ('p1','Y','2026-01-01','2026-12-31','x')").run();
    applyStarterCategoryRenames(db);
    applyStarterCategoryRenames(db);
    expect(notes(db)).toHaveLength(1);
  });

  test("running twice changes nothing further, even after a later edit", () => {
    const db = fresh(); seed(db);
    applyStarterCategoryRenames(db);
    const once = dump(db, []);
    db.prepare("INSERT INTO budget_lines(plan_id,planning_category,period,amount_cents) VALUES ('p1','Gas','',5)").run();
    const edited = dump(db, []);
    applyStarterCategoryRenames(db);
    expect(dump(db, [])).toEqual(edited);
    expect(edited).not.toEqual(once);
  });

  test("a forced write failure rolls everything back and leaves no completion record", () => {
    const db = fresh(); seed(db);
    const before = dump(db, []);
    db.exec("CREATE TRIGGER boom BEFORE UPDATE ON wishlist_items BEGIN SELECT RAISE(ABORT, 'forced'); END");
    expect(() => applyStarterCategoryRenames(db)).toThrow(/forced/);
    expect(dump(db, [])).toEqual(before);
    db.exec("DROP TRIGGER boom");
    applyStarterCategoryRenames(db);
    expect(count(db, "SELECT count(*) FROM budget_lines WHERE planning_category='Gasoline'")).toBe(2);
  });

  test("a bank import after the rename files Gas and Gas & Electric under the new names, never the old lines", () => {
    const db = fresh(); seed(db);
    applyStarterCategoryRenames(db);
    const mapping = Object.fromEntries((db.prepare("SELECT source_category s, planning_category p FROM category_mappings").all() as { s: string; p: string }[]).map(r => [r.s, r.p]));
    const txn = (c: string) => ({ sourceTransactionId: "n", accountId: "a1", date: "2026-04-01", amountCents: -100, sourceCategory: c, merchant: null, isTransfer: false, sourceUpdatedAt: null }) as never;
    expect(classify(txn("Gas"), mapping).planningCategory).toBe("Gasoline");
    expect(classify(txn("Gas & Electric"), mapping).planningCategory).toBe("Utilities");
  });
});

test("opening a repository never runs the rename (file commands and fixtures stay as they are)", () => {
  const repo = new NodeRepository(":memory:");
  const db = repo.connection();
  db.prepare("INSERT INTO plans VALUES ('p1','Y','2026-01-01','2026-12-31','x')").run();
  db.prepare("INSERT INTO budget_lines(plan_id,planning_category,period,amount_cents) VALUES ('p1','Gas','',1)").run();
  expect(db.prepare("SELECT planning_category FROM budget_lines").pluck().get()).toBe("Gas");
  expect(db.prepare("SELECT count(*) FROM app_settings WHERE key=?").pluck().get(STARTER_RENAMES_KEY)).toBe(0);
});

// What the screens total: rules, adjustments and mappings applied to the stored rows.
function totals(repo: NodeRepository): Record<string, number> {
  const accounts = repo.getAccounts() as Account[];
  const mapping = repo.getCategoryMappings();
  const prepared = prepareTransactions(repo.getTransactions() as NormalizedTxn[], { rules: repo.getCategorizationRules(), adjustments: repo.getTransactionAdjustments(), accounts, mapping, health: readHealthInput(repo) });
  const out: Record<string, number> = {};
  for (const r of rollupMonthly(prepared, accounts, mapping)) out[r.planningCategory + "/" + r.kind] = (out[r.planningCategory + "/" + r.kind] ?? 0) + r.amountCents;
  return out;
}
function household() {
  const repo = new NodeRepository(":memory:");
  const db = repo.connection();
  db.pragma("foreign_keys = OFF");
  db.prepare("INSERT INTO accounts(id,name) VALUES ('a1','Toy Box')").run();
  const add = (id: string, cents: number, category: string | null, payee: string) => db.prepare(
    "INSERT INTO transactions(source_transaction_id,account_id,date,amount_cents,source_category,payee,first_seen_at,last_seen_at) VALUES (?,'a1','2026-03-05',?,?,?,'x','x')").run(id, -cents, category, payee);
  add("bank", 4000, "Gas", "Toy Fuel");        // the bank sends Gas
  add("ruled", 2500, null, "Pump Example");     // a rule files it under Gas
  add("dropped", 900, null, "Pump Example");    // a rule files it under Gas, then an exclusion on Gas drops it
  add("other", 1200, "Groceries", "Toy Market");
  db.prepare("INSERT INTO categorization_rules(payee_contains, to_category) VALUES ('Pump', 'Gas')").run();
  return { repo, db };
}

describe("figures never move through the rename", () => {
  test("an exclusion that matched Gas still excludes it after start-up", () => {
    const { repo, db } = household();
    db.prepare("INSERT INTO transaction_adjustments(match_kind,match_category,match_amount_cents,action) VALUES ('category_amount','Gas',-900,'exclude')").run();
    const before = totals(repo);
    applyStarterCategoryRenames(db);
    const after = totals(repo);
    // The 900 stays out, the other Gas charges land on Gasoline, nothing else changes.
    expect(after).toEqual({ "Gasoline/expense": before["Gas/expense"]!, "Groceries/expense": before["Groceries/expense"]! });
    expect(before["Gas/expense"]).toBe(6500);
  });

  test("a household's own mapping Gas to Car costs keeps every Gas charge there, bank-sent or rule-made", () => {
    const { repo, db } = household();
    db.prepare("INSERT INTO category_mappings VALUES ('Gas','Car costs')").run();
    const before = totals(repo);
    expect(before["Car costs/expense"]).toBe(4000 + 2500 + 900);
    applyStarterCategoryRenames(db);
    expect(totals(repo)).toEqual(before);
    expect(db.prepare("SELECT planning_category FROM category_mappings WHERE source_category='Gas'").pluck().get()).toBe("Car costs");
  });
});
