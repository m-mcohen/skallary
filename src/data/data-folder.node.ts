// src/data/data-folder.node.ts
//
// The one place that decides which folder holds the app's data: the database and, if banks
// are linked, the SimpleFIN setup token. Every server module, the CLI and the scripts ask here.
//
// The folder sits inside the base folder (the system data location, or an existing database under $HOME):
//   1. <base>\skallary, when it holds the database;
//   2. otherwise <base>\finance, when it holds the database (copies set up before the app
//      was named Skallary keep their data where it is);
//   3. otherwise <base>\skallary (a new install).
// Nothing is ever moved, copied or renamed between the two folders. Reading the choice creates
// nothing; the caller that opens the database creates the folder.
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** The folder new installs use. */
export const DATA_FOLDER = "skallary";
/** The folder copies set up under the app's old name still use. */
export const OLD_DATA_FOLDER = "finance";
/** The database's file name, the same in either folder. */
export const DB_FILE = "finance.db";

type Env = Record<string, string | undefined>;
/** Where a new install's data folder goes, without inspecting the file system. */
export function freshAppDataBase(env: Env = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.LOCALAPPDATA) return env.LOCALAPPDATA;
  if (platform === "win32" && env.HOME && isAbsolute(env.HOME)) return env.HOME;
  if (platform !== "win32" && platform !== "darwin" && env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME)) return env.XDG_DATA_HOME;
  if (!env.HOME || !isAbsolute(env.HOME)) throw new Error("Could not find a usable home folder. Set HOME to your full home folder path.");
  if (platform === "win32") return env.HOME;
  return platform === "darwin" ? join(env.HOME, "Library", "Application Support") : join(env.HOME, ".local", "share");
}
/** An existing database in the old home location wins over a new location with none. */
export function appDataBase(env: Env = process.env, platform: NodeJS.Platform = process.platform, exists: (path: string) => boolean = existsSync): string {
  const fresh = freshAppDataBase(env, platform);
  if (env.LOCALAPPDATA || platform === "win32") return fresh;
  if (possibleDbFiles(fresh).some(exists)) return fresh;
  if (env.HOME && possibleDbFiles(env.HOME).some(exists)) return env.HOME;
  return fresh;
}

/** Every base folder a database may sit in on this computer: the system data location, then the old home location. */
export function possibleBases(env: Env = process.env, platform: NodeJS.Platform = process.platform): string[] {
  const fresh = freshAppDataBase(env, platform);
  return env.LOCALAPPDATA || platform === "win32" || !env.HOME ? [fresh] : [fresh, env.HOME];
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

/** Sample builds keep Windows' missing-folder refusal and share the other systems' data location. */
export function sampleBuildBase(env: Env = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
  return env.LOCALAPPDATA || (platform === "win32" ? undefined : freshAppDataBase(env, platform));
}
