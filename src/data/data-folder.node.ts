// src/data/data-folder.node.ts
//
// The one place that decides which folder holds the app's data: the database and, if banks
// are linked, the SimpleFIN setup token. Every server module, the CLI and the scripts ask here.
//
// The folder sits inside the base folder (%LOCALAPPDATA%, or $HOME outside Windows):
//   1. <base>\skallary, when it holds the database;
//   2. otherwise <base>\finance, when it holds the database (copies set up before the app
//      was named Skallary keep their data where it is);
//   3. otherwise <base>\skallary (a new install).
// Nothing is ever moved, copied or renamed between the two folders. Reading the choice creates
// nothing; the caller that opens the database creates the folder.
import { existsSync } from "node:fs";
import { join } from "node:path";

/** The folder new installs use. */
export const DATA_FOLDER = "skallary";
/** The folder copies set up under the app's old name still use. */
export const OLD_DATA_FOLDER = "finance";
/** The database's file name, the same in either folder. */
export const DB_FILE = "finance.db";

/** The base folder the data folder sits in: %LOCALAPPDATA%, else $HOME, else the current folder. */
export function appDataBase(): string {
  return process.env.LOCALAPPDATA || process.env.HOME || ".";
}

/** The app's data folder inside `base`, by the rule above. */
export function dataFolder(base: string = appDataBase()): string {
  const current = join(base, DATA_FOLDER);
  if (existsSync(join(current, DB_FILE))) return current;
  const old = join(base, OLD_DATA_FOLDER);
  if (existsSync(join(old, DB_FILE))) return old;
  return current;
}

/** The database file inside `base`, by the rule above. */
export function dbFile(base: string = appDataBase()): string {
  return join(dataFolder(base), DB_FILE);
}

/** Both places a database can sit inside `base`, whichever the rule picks. For guards that must refuse either. */
export function possibleDbFiles(base: string): string[] {
  return [join(base, DATA_FOLDER, DB_FILE), join(base, OLD_DATA_FOLDER, DB_FILE)];
}
