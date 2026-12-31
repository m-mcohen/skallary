// server/db/openDb.ts
// Opens the same app database the CLI uses:
// finance.db in the app's data folder, which src/data/data-folder.node.ts picks:
// %LOCALAPPDATA%\skallary, or %LOCALAPPDATA%\finance for copies set up before the rename.
import { dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { NodeRepository } from "../../src/data/repo.node.js";
import { applyStarterCategoryRenames } from "../../src/data/starter-category-renames.node.js";
import { dbFileHere } from "../../src/data/moved.node.js";

export function dbPath(): string {
  const file = dbFileHere();
  mkdirSync(dirname(file), { recursive: true });
  return file;
}

let repo: NodeRepository | null = null;

// Singleton: one NodeRepository (one better-sqlite3 connection) per server process.
export function openRepo(): NodeRepository {
  return (repo ??= new NodeRepository(dbPath()));
}

// App start-up only (server/index.ts): renames the starter spending lines once in an existing
// database. Not part of openRepo, so file commands (`skl --db`) and test fixtures never run it.
export function openRepoAtStartup(): NodeRepository {
  const opened = openRepo();
  try { applyStarterCategoryRenames(opened.connection()); }
  catch { console.error("The starter category names could not be updated this time. Nothing was changed; it will try again at the next start."); }
  return opened;
}
