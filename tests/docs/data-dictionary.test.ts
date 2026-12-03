// tests/docs/data-dictionary.test.ts
//
// docs/data-dictionary.md must name every table and column the migrations build, and nothing
// that no longer exists. The test builds a fresh database from migrations/, reads its tables and
// columns, and compares them with the "## Tables" section of the document: a heading
// "### `table`" per table, and a row starting "| `column` |" per column under it.
import { expect, test } from "vitest";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyMigrations } from "../../src/data/migrate.node";

const DOC = join(dirname(fileURLToPath(import.meta.url)), "../../docs/data-dictionary.md");

/** table name -> its column names, as the migrations build them. */
function schemaFromMigrations(): Map<string, string[]> {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name")
      .pluck()
      .all() as string[];
    return new Map(tables.map((t) => [t, (db.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(t) as string[])]));
  } finally {
    db.close();
  }
}

/** table name -> its documented column names, from the "## Tables" section. */
function schemaFromDoc(markdown: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let inTables = false;
  let current: string[] | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^## /.test(line)) {
      inTables = /^## Tables\s*$/.test(line);
      current = null;
      continue;
    }
    if (!inTables) continue;
    const heading = /^### `([^`]+)`/.exec(line);
    if (heading) {
      current = out.get(heading[1]) ?? [];
      out.set(heading[1], current);
      continue;
    }
    const row = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (row && current) current.push(row[1]);
  }
  return out;
}

function differences(actual: Map<string, string[]>, documented: Map<string, string[]>): string[] {
  const problems: string[] = [];
  for (const [table, columns] of actual) {
    const doc = documented.get(table);
    if (!doc) { problems.push(`table ${table} is missing from the data dictionary`); continue; }
    for (const c of columns) if (!doc.includes(c)) problems.push(`column ${table}.${c} is missing from the data dictionary`);
    for (const c of doc) if (!columns.includes(c)) problems.push(`column ${table}.${c} is documented but does not exist`);
    const repeated = doc.filter((c, i) => doc.indexOf(c) !== i);
    for (const c of new Set(repeated)) problems.push(`column ${table}.${c} is documented more than once`);
  }
  for (const table of documented.keys()) if (!actual.has(table)) problems.push(`table ${table} is documented but does not exist`);
  return problems;
}

test("the data dictionary names every table and column the migrations build, and nothing else", () => {
  const actual = schemaFromMigrations();
  const documented = schemaFromDoc(readFileSync(DOC, "utf8"));
  expect(actual.size).toBeGreaterThan(0);
  expect(differences(actual, documented)).toEqual([]);
});

test("the check catches a missing table, a missing column and a stale entry", () => {
  const actual = new Map([["a", ["x", "y"]], ["b", ["z"]]]);
  const doc = schemaFromDoc(["## Tables", "### `a`", "| `x` | TEXT |", "| `old` | TEXT |", "### `gone`", "| `q` | TEXT |", "## After", "### `b`", "| `z` | TEXT |"].join("\n"));
  expect(differences(actual, doc)).toEqual([
    "column a.y is missing from the data dictionary",
    "column a.old is documented but does not exist",
    "table b is missing from the data dictionary",
    "table gone is documented but does not exist",
  ]);
});
