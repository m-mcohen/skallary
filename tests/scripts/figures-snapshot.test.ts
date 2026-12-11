import { expect, it } from "vitest";
import Database from "better-sqlite3";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, linkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { applyMigrations } from "../../src/data/migrate.node.js";
import { compareSnapshots } from "../../scripts/figures-compare.js";
import { figureCategoryOrder } from "../../scripts/lib/figure-category-order.js";

/** A copy folder holding a made-up household: one account, one plan with one line, three transactions. */
function madeUpCopy(): string {
  const root = mkdtempSync(join(tmpdir(), "snapshot-"));
  mkdirSync(join(root, "finance"));
  const db = new Database(join(root, "finance", "finance.db"));
  try {
    applyMigrations(db);
    db.pragma("foreign_keys = OFF");
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name <> '_migrations'").pluck().all() as string[];
    for (const name of tables) db.exec('DELETE FROM "' + name.replaceAll('"', '""') + '"');
    db.exec("INSERT INTO accounts(id,name) VALUES ('toy','Toy Box')");
    db.exec("INSERT INTO plans VALUES ('toy','Toy year','2026-01-01','2026-12-31','2026-01-01')");
    db.exec("INSERT INTO budget_lines(plan_id,planning_category,period,amount_cents) VALUES ('toy','Toy blocks','',98765)");
    const insert = db.prepare("INSERT INTO transactions(source_transaction_id,account_id,date,amount_cents,source_category,first_seen_at,last_seen_at) VALUES (?, 'toy', ?, ?, 'Toy blocks', ?, ?)");
    for (const [i, day] of ["2026-01-01", "2026-02-01", "2026-03-01"].entries()) insert.run("toy-" + i, day, -10000, day, day);
  } finally { db.close(); }
  return root;
}

function snapshotOf(root: string, name: string, ...args: string[]): string {
  const file = join(root, name);
  execFileSync(process.execPath, ["--import", "tsx", "scripts/figures-snapshot.ts", root, file, ...args]);
  return readFileSync(file, "utf8");
}

it("captures the made-up household reproducibly as of its newest transaction", () => {
  const root = madeUpCopy();
  try {
    const first = snapshotOf(root, "first.json");
    const snapshot = JSON.parse(first);
    expect(snapshot.today).toBe("2026-03-01");
    expect(Object.keys(snapshot.cases)).toEqual(expect.arrayContaining(["budget-2026", "dashboard-2026-03", "forecast", "reports", "ledger", "net-worth-included", "net-worth-excluded", "charity-2026", "salary", "row-counts"]));
    expect(snapshot.cases["row-counts"].transactions).toBe(3);
    expect(snapshot.cases["row-counts"]).not.toHaveProperty("_migrations");
    expect(snapshotOf(root, "second.json", "--today", "2026-03-01")).toBe(first);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it("leaves the copy it is given byte for byte as it was", () => {
  const root = madeUpCopy();
  try {
    const file = join(root, "finance", "finance.db");
    const before = readFileSync(file);
    snapshotOf(root, "out.json");
    expect(readFileSync(file).equals(before)).toBe(true);
    // The child run directly, with a pre-made folder named in the old environment variable
    // and holding a hard link to the copy, is refused (no parent to remove a copy), makes no copy, and leaves the target alone.
    // The child gets a private temp folder, so a real snapshot running elsewhere at the same
    // moment cannot add a copy to the list being compared.
    const priv = mkdtempSync(join(tmpdir(), "snapshot-private-"));
    const trap = mkdtempSync(join(priv, "figures-snapshot-"));
    try {
      mkdirSync(join(trap, "finance"));
      linkSync(file, join(trap, "finance", "finance.db"));
      const copies = () => readdirSync(priv).filter(n => n.startsWith("figures-snapshot-")).sort();
      const left = copies();
      expect(() => execFileSync(process.execPath, ["--import", "tsx", "scripts/figures-snapshot.ts", root, join(root, "again.json")],
        { stdio: "pipe", env: { ...process.env, TEMP: priv, TMP: priv, TMPDIR: priv, FIGURES_SNAPSHOT_CHILD: "1", FIGURES_SNAPSHOT_WORK: trap } })).toThrow();
      expect(copies()).toEqual(left);
      expect(readFileSync(file).equals(before)).toBe(true);
    } finally { rmSync(priv, { recursive: true, force: true }); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it("keeps the Salary page's and the top bar's Salary needed as two figures", () => {
  const root = madeUpCopy();
  try {
    const salary = JSON.parse(snapshotOf(root, "out.json")).cases.salary;
    expect(salary).toHaveProperty("needed-ladder");
    expect(salary).toHaveProperty("needed-top-bar");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

/** A made-up household with one budget line and one purchase per named category; the nth category's purchase is 1000 * n cents (plus bump on the first). */
function namedCopy(names: string[], bump = 0): string {
  const root = madeUpCopy();
  const db = new Database(join(root, "finance", "finance.db"));
  try {
    db.pragma("foreign_keys = OFF");
    db.exec("DELETE FROM budget_lines; DELETE FROM transactions");
    names.forEach((name, i) => {
      db.prepare("INSERT INTO budget_lines(plan_id,planning_category,period,amount_cents) VALUES ('toy',?,'',?)").run(name, 5000 * (i + 1));
      db.prepare("INSERT INTO transactions(source_transaction_id,account_id,date,amount_cents,source_category,first_seen_at,last_seen_at) VALUES (?, 'toy', '2026-03-01', ?, ?, '2026-03-01', '2026-03-01')")
        .run("n-" + i, -(1000 * (i + 1) + (i === 0 ? bump : 0)), name);
    });
  } finally { db.close(); }
  return root;
}
const snap = (root: string, name: string) => JSON.parse(snapshotOf(root, name));

it("orders categories so a renamed pair keeps its place, and keeps both when both exist", () => {
  expect(figureCategoryOrder(["Toy blocks", "Gas & Electric", "Groceries", "Gas"])).toEqual(["Gas", "Groceries", "Toy blocks", "Gas & Electric"]);
  expect(figureCategoryOrder(["Toy blocks", "Utilities", "Groceries", "Gasoline"])).toEqual(["Gasoline", "Groceries", "Toy blocks", "Utilities"]);
  expect(figureCategoryOrder(["Gasoline", "Gas", "Gas"])).toEqual(["Gas", "Gasoline"]);
});

it("gives a category the same figure ids and values before and after a rename, and a table of names", () => {
  const roots = [namedCopy(["Gas", "Gas & Electric", "Groceries", "Toy blocks"]), namedCopy(["Gasoline", "Utilities", "Groceries", "Toy blocks"])];
  try {
    const [before, after] = roots.map((r, i) => snap(r, "o" + i + ".json"));
    expect(before.labels.categories).toEqual(["Gas", "Groceries", "Toy blocks", "Gas & Electric"]);
    expect(after.labels.categories).toEqual(["Gasoline", "Groceries", "Toy blocks", "Utilities"]);
    const result = compareSnapshots(before, after, { Gas: "Gasoline", "Gas & Electric": "Utilities" });
    expect(result).toMatchObject({ changed: [], onlyInA: [], onlyInB: [], labelChanges: [] });
    expect(result.same).toBeGreaterThan(50);
    // Without the agreed mapping the renamed names are reported, never passed silently.
    expect(compareSnapshots(before, after).labelChanges.length).toBeGreaterThan(0);
  } finally { roots.forEach(r => rmSync(r, { recursive: true, force: true })); }
});

it("measures old and new names separately when both exist", () => {
  const root = namedCopy(["Gas", "Gasoline", "Toy blocks"]);
  try {
    const s = snap(root, "o.json");
    expect(s.labels.categories).toEqual(["Gas", "Gasoline", "Toy blocks"]);
    expect(s.cases.ledger["unbounded/category-1/expense"]).toBe(1000);
    expect(s.cases.ledger["unbounded/category-2/expense"]).toBe(2000);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it("still fails on a one-cent change in one amount", () => {
  const roots = [namedCopy(["Gas", "Groceries"]), namedCopy(["Gas", "Groceries"], 1)];
  try {
    const [a, b] = roots.map((r, i) => snap(r, "o" + i + ".json"));
    expect(compareSnapshots(a, b).changed.length).toBeGreaterThanOrEqual(1);
  } finally { roots.forEach(r => rmSync(r, { recursive: true, force: true })); }
});

it("with --rename-starter-categories, the figures match the un-renamed ones under the mapping, and the source copy is untouched", () => {
  const root = namedCopy(["Gas", "Gas & Electric", "Groceries", "Toy blocks"]);
  try {
    const file = join(root, "finance", "finance.db");
    const source = readFileSync(file);
    const before = snap(root, "before.json");
    const after = JSON.parse(snapshotOf(root, "after.json", "--rename-starter-categories"));
    expect(after.labels.categories).toEqual(["Gasoline", "Groceries", "Toy blocks", "Utilities"]);
    const map = { Gas: "Gasoline", "Gas & Electric": "Utilities" };
    expect(compareSnapshots(before, after, map)).toMatchObject({ onlyInA: [], onlyInB: [], labelChanges: [],
      // The rename's own bookkeeping rows, the only figures that move: the completion record and the two bank-name mappings.
      changed: ["row-counts/app_settings", "row-counts/category_mappings"] });
    expect(compareSnapshots(before, after).labelChanges.length).toBeGreaterThan(0);
    expect(readFileSync(file).equals(source)).toBe(true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
