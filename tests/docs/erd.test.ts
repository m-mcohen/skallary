// tests/docs/erd.test.ts
//
// docs/erd.md must draw every table the migrations build, with every column, and no table that
// no longer exists. Each table has exactly one box with its columns (its home area); a box
// with no columns stands for a table drawn in another area. `_migrations` is drawn as
// `migrations`, because a Mermaid name cannot start with an underscore.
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

/** drawn name -> columns of its box with columns; a name drawn twice with columns is an error. */
function boxesFromDoc(markdown: string): { full: Map<string, string[]>; dupes: string[] } {
  const full = new Map<string, string[]>();
  const dupes: string[] = [];
  const re = /^ {4}(\w+) \{\n((?: {8}.*\n)*) {4}\}$/gm;
  for (const m of markdown.replace(/\r\n/g, "\n").matchAll(re)) {
    const cols = m[2].split("\n").filter(Boolean).map((l) => l.trim().split(/\s+/)[1]);
    if (cols.length === 0) continue;
    if (full.has(m[1])) dupes.push(m[1]);
    full.set(m[1], cols);
  }
  return { full, dupes };
}

const drawnName = (table: string) => table.replace(/^_/, "");

test("the diagram draws every table and column once, and nothing that no longer exists", () => {
  const schema = schemaFromMigrations();
  const { full, dupes } = boxesFromDoc(readFileSync(DOC, "utf8"));
  expect(dupes).toEqual([]);
  const expected = new Map([...schema].map(([t, cols]) => [drawnName(t), [...cols].sort()]));
  const drawn = new Map([...full].map(([t, cols]) => [t, [...cols].sort()]));
  expect([...drawn.keys()].sort()).toEqual([...expected.keys()].sort());
  for (const [t, cols] of expected) expect(drawn.get(t), t).toEqual(cols);
});
