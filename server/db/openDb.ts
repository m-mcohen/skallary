// server/db/openDb.ts
// Opens the same app database the CLI uses:
// finance.db in the app's data folder, which src/data/data-folder.node.ts picks:
// %LOCALAPPDATA%\skallary, or %LOCALAPPDATA%\finance for copies set up before the rename.
import { dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { NodeRepository } from "../../src/data/repo.node.js";
import { dbFile } from "../../src/data/data-folder.node.js";

export function dbPath(): string {
  const file = dbFile();
  mkdirSync(dirname(file), { recursive: true });
  return file;
}

let repo: NodeRepository | null = null;

// Singleton: one NodeRepository (one better-sqlite3 connection) per server process.
export function openRepo(): NodeRepository {
  return (repo ??= new NodeRepository(dbPath()));
}
