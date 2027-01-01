// src/data/moved.node.ts
//
// When the app's data has moved to another computer (README, "Running it on a home server"), the
// old data folder holds a note, moved-to.txt, with the app's new address and nothing else. Then
// nothing here starts over with an empty database: the launcher (scripts/launch.ps1, which follows
// the same rule) opens the address, and skl asks the app there.
// The note counts only while no data folder holds a database, so putting the database back
// undoes the move.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { appDataBase, dbFile, possibleBases, possibleDbFiles } from "./data-folder.node.js";

export const MOVED_FILE = "moved-to.txt";

/** The words are for the person; nothing was opened or created. */
export class DataMovedError extends Error {}

/** The app's new address (no slash at the end), or null when the data is here or was never set up. */
export function movedTo(base?: string, env = process.env, platform = process.platform): string | null {
  const databases = (base === undefined ? possibleBases(env, platform) : [base]).flatMap(possibleDbFiles);
  if (databases.some((file) => existsSync(file))) return null;
  const note = databases.map((file) => join(dirname(file), MOVED_FILE)).find((file) => existsSync(file));
  if (!note) return null;
  const address = readFileSync(note, "utf8").trim();
  if (!/^https:\/\/[a-z0-9.-]+(:[0-9]+)?\/?$/i.test(address)) {
    throw new DataMovedError(`${note} should hold only the app's new address, such as https://money.example.net. Nothing was opened. Correct the address, or put the database back beside it.`);
  }
  return address.replace(/\/$/, "");
}

/** The database file to open, or a DataMovedError when the data is on another computer. */
export function dbFileHere(base?: string, env = process.env, platform = process.platform): string {
  const address = movedTo(base, env, platform);
  if (address) throw new DataMovedError(`Your Skallary data has moved. Open ${address} instead. Nothing was opened or changed here.`);
  return dbFile(base ?? appDataBase(env, platform));
}
