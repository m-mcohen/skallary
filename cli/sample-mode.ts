import { sampleStartFile } from "../server/platform.js";
import Database from "better-sqlite3";
import { join, normalize } from "node:path";
import { SAMPLE_STAMP_KEY } from "../src/domain/sample-data.js";
import { freshAppDataBase } from "../src/data/data-folder.node.js";
export class Refused extends Error {}

/** The two sample folders inside LOCALAPPDATA: the filled sample's, and the walk-through's. */
const FILLED_FOLDER = "skallary-sample";
const WALKTHROUGH_FOLDER = "skallary-walkthrough";

/**
 * Sample mode: the port is pinned, and the folder is the one the launcher named for the running
 * sample (SKALLARY_SAMPLE_BASE, set by the commands window). Only the two sample folders are
 * accepted; anything else falls back to the filled sample's folder, never the real app's.
 */
export function sampleMode(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): { port: "4330"; base: string } | null {
  if (env.SKALLARY_SAMPLE !== "1") return null;
  if (platform === "win32" && !env.LOCALAPPDATA) throw new Refused("LOCALAPPDATA is not set, so the sample folder cannot be found.");
  const local = freshAppDataBase(env, platform);
  const filled = join(local, FILLED_FOLDER);
  const walkthrough = join(local, WALKTHROUGH_FOLDER);
  const named = env.SKALLARY_SAMPLE_BASE ? normalize(env.SKALLARY_SAMPLE_BASE).replace(/[\\/]+$/, "").toLowerCase() : null;
  const base = named === walkthrough.toLowerCase() ? walkthrough : filled;
  return { port: "4330", base };
}

export async function assertSampleServer(base: string): Promise<void> {
  let instance: { sample?: boolean };
  try {
    const response = await fetch(base + "/api/instance", { headers: { Connection: "close" }, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error("unavailable");
    instance = await response.json() as { sample?: boolean };
  } catch {
    throw new Refused(`The sample app is not running. Start it with ${sampleStartFile()}, then try again.`);
  }
  if (instance?.sample !== true) throw new Refused("That is not the sample app, so nothing was done.");
}

export function assertSampleDb(file: string): void {
  let db: Database.Database | undefined;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SAMPLE_STAMP_KEY) as { value: string } | undefined;
    if (row?.value === "true") return;
  } catch {
    // Missing, unreadable and unstamped databases are all refused before opening for writes.
  } finally {
    db?.close();
  }
  throw new Refused("That database is not sample data, so nothing was done.");
}
