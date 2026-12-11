// tests/docs/erd.test.ts
//
// docs/erd.md must list every table the migrations build, in exactly one section's table list
// (a row starting "| [`table`](data-dictionary.md#table) |"), and list nothing that no longer
// exists. Each column drawn in a diagram box must exist in its table, and each table is drawn
// with columns at most once (a box with no columns stands for a table drawn elsewhere).
import { expect, test } from "vitest";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyMigrations } from "../../src/data/migrate.node";

const DOC = join(dirname(fileURLToPath(import.meta.url)), "../../docs/erd.md");

function schemaFromMigrations(): Map<string, string[]> {
  const db = new Database(":memory:");
  try {
    applyMigrations(db);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name")
      .pluck()
      .all() as string[];
    return new Map(tables.map((t) => [t, db.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(t) as string[]]));
  } finally {
    db.close();
  }
}

const doc = () => readFileSync(DOC, "utf8").replace(/\r\n/g, "\n");

test("every table is listed once, and nothing that no longer exists", () => {
  const listed = [...doc().matchAll(/^\| \[`([^`]+)`\]\(data-dictionary\.md#([^)]+)\) \|/gm)];
  for (const m of listed) expect(m[2], `${m[1]} links to its own entry`).toBe(m[1]);
  const names = listed.map((m) => m[1]);
  expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  expect([...names].sort()).toEqual([...schemaFromMigrations().keys()].sort());
});

test("every drawn column exists in its table, and each table is drawn in full at most once", () => {
  const schema = schemaFromMigrations();
  const drawnFull: string[] = [];
  for (const m of doc().matchAll(/^ {4}(\w+) \{\n((?: {8}.*\n)*) {4}\}$/gm)) {
    const cols = m[2].split("\n").filter(Boolean).map((l) => l.trim().split(/\s+/)[1]);
    if (cols.length === 0) continue;
    drawnFull.push(m[1]);
    const table = schema.has(m[1]) ? m[1] : `_${m[1]}`;
    expect(schema.has(table), `${m[1]} is a table`).toBe(true);
    for (const c of cols) expect(schema.get(table), `${m[1]}.${c}`).toContain(c);
  }
  expect(drawnFull.filter((n, i) => drawnFull.indexOf(n) !== i)).toEqual([]);
  expect(drawnFull.length).toBeGreaterThan(30);
});
