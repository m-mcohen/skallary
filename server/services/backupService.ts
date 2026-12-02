// server/services/backupService.ts -- the app's own daily database backup.
//
// Once a calendar day (at start, and on the first request of a new day), the open database is
// copied into the "backups" folder next to it with SQLite's online backup API (the database runs
// in WAL mode, so a plain file copy could miss recent changes). The copy is checked with
// integrity_check and kept only when that says "ok". Then old backups are pruned (see
// src/domain/backups.ts), and, when the person chose a folder under Settings, Backups, the new
// backup is copied there too and that folder is pruned the same way. Nothing here ever blocks
// start-up or a request; a failure is one log line and the app keeps running.
import Database from "better-sqlite3";
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { dbPath, openRepo } from "../db/openDb.js";
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import { isSampleInstance } from "../instance.js";
import {
  BACKUP_COPY_FOLDER_KEY, BACKUP_COPY_STATUS_KEY, BACKUP_FOLDER_NAME, backupCopyStatusFromSetting, backupFileName,
  backupsToDelete, cleanBackupCopyFolder, hasAutoBackupOn, parseBackupName, type BackupCopyStatus,
} from "../../src/domain/backups.js";
import { localDateIso } from "../../src/domain/period.js";

export interface BackupOptions {
  /** The open database to back up. */
  db: Database.Database;
  /** The folder that holds the database; backups go in its "backups" subfolder. */
  dataDir: string;
  now?: () => Date;
  /** The "Also copy backups to" folder, or null. */
  copyFolder?: string | null;
  /** Checks a finished copy; "ok" keeps it. Tests pass a stand-in. */
  check?: (file: string) => string;
}

export interface BackupResult {
  /** The new backup's full path, or null when today's was already made or the copy failed its check. */
  made: string | null;
  /** Names removed from the backups folder. */
  deleted: string[];
  /** How the copy to the chosen folder went; null when no folder is chosen or nothing was made. */
  copy: BackupCopyStatus | null;
  /** Why no backup was made, in plain words, when one should have been. */
  error: string | null;
}

export function backupFolder(dataDir: string): string {
  return join(dataDir, BACKUP_FOLDER_NAME);
}

/** The folder the app's own database lives in, found the same way the server opens it. */
export function appDataDir(): string {
  return dirname(dbPath());
}

/** SQLite's own check of a file; "ok" means sound. Also makes the copy a single standalone file. */
export function integrityCheck(file: string): string {
  const db = new Database(file, { fileMustExist: true });
  try {
    // The backup carries the source's WAL setting; a one-file database is simpler to restore.
    db.pragma("journal_mode = DELETE");
    return String(db.pragma("integrity_check", { simple: true }));
  } finally {
    db.close();
  }
}

/** Removes a file and any journal files SQLite left beside it; a missing file is fine. */
function safeUnlink(file: string): void {
  for (const f of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) {
    try {
      unlinkSync(f);
    } catch {
      // Already gone.
    }
  }
}

/** Deletes the app's own old backups in `folder`; nothing else in it is ever touched. */
export function pruneBackups(folder: string, now: Date): string[] {
  const doomed = backupsToDelete(readdirSync(folder), now);
  const deleted: string[] = [];
  for (const name of doomed) {
    try {
      unlinkSync(join(folder, name));
      deleted.push(name);
    } catch (e) {
      console.error(`Backup clean-up: could not delete ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return deleted;
}

function copyError(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === "ENOENT") return "folder not found";
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") return "the app is not allowed to save there";
  if (code === "ENOSPC") return "the drive is full";
  return e instanceof Error ? e.message : String(e);
}

/** Copies `file` into `folder` and prunes the app's backups there. Never throws. */
function copyToFolder(file: string, folder: string, now: Date): BackupCopyStatus {
  const day = localDateIso(now);
  try {
    if (!existsSync(folder) || !statSync(folder).isDirectory()) return { folder, day, error: "folder not found" };
    const name = file.slice(dirname(file).length + 1);
    const partial = join(folder, `${name}.partial`);
    try {
      copyFileSync(file, partial);
      renameSync(partial, join(folder, name));
    } catch (e) {
      safeUnlink(partial);
      throw e;
    }
    pruneBackups(folder, now);
    return { folder, day, error: null };
  } catch (e) {
    return { folder, day, error: copyError(e) };
  }
}

/** Makes today's backup unless one was already made today. Throws only on a programming error. */
export async function runBackup({ db, dataDir, now = () => new Date(), copyFolder = null, check = integrityCheck }: BackupOptions): Promise<BackupResult> {
  const folder = backupFolder(dataDir);
  mkdirSync(folder, { recursive: true });
  const when = now();
  if (hasAutoBackupOn(readdirSync(folder), localDateIso(when))) return { made: null, deleted: [], copy: null, error: null };

  const name = backupFileName(when, "auto");
  const final = join(folder, name);
  // Written under a name the clean-up never matches, and renamed only once it is checked.
  const partial = `${final}.partial`;
  try {
    await db.backup(partial);
    const result = check(partial);
    if (result !== "ok") {
      safeUnlink(partial);
      return { made: null, deleted: [], copy: null, error: `the copy failed SQLite's integrity check (${result}), so it was discarded` };
    }
    renameSync(partial, final);
  } catch (e) {
    safeUnlink(partial);
    return { made: null, deleted: [], copy: null, error: e instanceof Error ? e.message : String(e) };
  }

  const deleted = pruneBackups(folder, now());
  const copy = copyFolder ? copyToFolder(final, copyFolder, now()) : null;
  return { made: final, deleted, copy, error: null };
}

// --- The running server's daily backup ---

let running: Promise<void> | null = null;
let doneDay: string | null = null;

/** True while a backup is being made. Anything that stops the server should wait for it. */
export function backupInProgress(): boolean {
  return running !== null;
}

/** Settles when the backup in progress (if any) has finished. */
export function backupSettled(): Promise<void> {
  return running ?? Promise.resolve();
}

/**
 * Starts today's backup in the background if it is due. Returns at once; never throws.
 * Off for sample data, under tests (NODE_ENV=test) and when FINANCE_NO_BACKUP is set.
 */
export function backupWhenDue(env: Record<string, string | undefined> = process.env, now: () => Date = () => new Date()): void {
  if (running || env.NODE_ENV === "test" || env.FINANCE_NO_BACKUP) return;
  const today = localDateIso(now());
  if (doneDay === today) return;
  doneDay = today;
  running = (async () => {
    try {
      if (isSampleInstance()) return;
      const copyFolder = getBackupCopyFolder();
      const result = await runBackup({ db: openRepo().connection(), dataDir: appDataDir(), now, copyFolder });
      if (result.error) console.error(`Daily backup failed: ${result.error}. The app keeps running.`);
      else if (result.made) console.log(`Daily backup saved: ${result.made}${result.deleted.length ? ` (${result.deleted.length} old backups removed)` : ""}`);
      if (result.copy) {
        sqliteFinanceRepository().setSetting(BACKUP_COPY_STATUS_KEY, JSON.stringify(result.copy));
        if (result.copy.error) console.error(`Backup copy to ${result.copy.folder} skipped: ${result.copy.error}. The backup in the app's folder is kept.`);
      }
    } catch (e) {
      console.error(`Daily backup failed: ${e instanceof Error ? e.message : String(e)}. The app keeps running.`);
    } finally {
      running = null;
    }
  })();
}

/** Only for tests: forget that today's backup was started. */
export function resetBackupDayForTests(): void {
  doneDay = null;
}

// --- Settings, Backups ---

export function getBackupCopyFolder(): string | null {
  const raw = sqliteFinanceRepository().getSetting(BACKUP_COPY_FOLDER_KEY);
  return raw ? raw : null;
}

const sameFolder = (a: string, b: string) =>
  process.platform === "win32" ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);

/** Saves the folder (or null to stop copying); a bad value throws a plain message and writes nothing. */
export function setBackupCopyFolder(raw: unknown): void {
  const v = cleanBackupCopyFolder(raw);
  if (v !== null && typeof v === "object") throw new Error(v.error);
  if (v !== null) {
    if (sameFolder(v, backupFolder(appDataDir()))) throw new Error("That is the folder the app already keeps its backups in. Pick a different folder.");
    if (!existsSync(v) || !statSync(v).isDirectory()) throw new Error("That folder was not found. Check the path, or plug in the drive and try again.");
  }
  sqliteFinanceRepository().setSetting(BACKUP_COPY_FOLDER_KEY, v ?? "");
}

export interface BackupStatus {
  /** Where the app keeps its backups. */
  folder: string;
  /** How many backups are there now. */
  count: number;
  /** When the newest one was made (local time, "YYYY-MM-DDTHH:MM:SS"), or null when there is none. */
  lastMadeAt: string | null;
  copyFolder: string | null;
  /** The last copy's outcome, shown only while it is about the folder chosen now. */
  copyStatus: BackupCopyStatus | null;
}

export function getBackupStatus(): BackupStatus {
  const folder = backupFolder(appDataDir());
  let names: string[] = [];
  try {
    names = readdirSync(folder);
  } catch {
    // No backup yet.
  }
  const files = names.map(parseBackupName).filter((f) => f !== null);
  const newest = files.reduce<Date | null>((m, f) => (!m || f.madeAt > m ? f.madeAt : m), null);
  const pad = (n: number) => String(n).padStart(2, "0");
  const copyFolder = getBackupCopyFolder();
  const status = backupCopyStatusFromSetting(sqliteFinanceRepository().getSetting(BACKUP_COPY_STATUS_KEY));
  return {
    folder,
    count: files.length,
    lastMadeAt: newest ? `${localDateIso(newest)}T${pad(newest.getHours())}:${pad(newest.getMinutes())}:${pad(newest.getSeconds())}` : null,
    copyFolder,
    copyStatus: status && copyFolder && status.folder === copyFolder ? status : null,
  };
}
