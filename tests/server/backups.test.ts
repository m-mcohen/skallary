// tests/server/backups.test.ts -- the daily backup, its clean-up, the copy folder and its setting.
// Temp folders only (LOCALAPPDATA points at a mkdtemp folder before the server modules load); the
// clock is always passed in.
import { beforeAll, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { backupFileName, parseBackupName } from "../../src/domain/backups";

let svc: typeof import("../../server/services/backupService.js");
let openRepo: typeof import("../../server/db/openDb.js").openRepo;

beforeAll(async () => {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "fin-backups-"));
  ({ openRepo } = await import("../../server/db/openDb.js"));
  svc = await import("../../server/services/backupService.js");
  openRepo();
});

const at = (y: number, m: number, d: number, h = 3) => new Date(y, m - 1, d, h, 0, 0);

/** A fresh source database in WAL mode with one row, and a data folder for it. */
function source(): { db: Database.Database; dataDir: string } {
  const dataDir = mkdtempSync(join(tmpdir(), "fin-backups-src-"));
  const db = new Database(join(dataDir, "finance.db"));
  db.pragma("journal_mode = WAL");
  db.exec("create table t (v text); insert into t values ('hello')");
  return { db, dataDir };
}

describe("the daily backup", () => {
  it("makes one backup a day, a sound one-file copy with the data in it", async () => {
    const { db, dataDir } = source();
    const first = await svc.runBackup({ db, dataDir, now: () => at(2026, 3, 10, 9) });
    expect(first.error).toBeNull();
    expect(first.made).not.toBeNull();
    const again = await svc.runBackup({ db, dataDir, now: () => at(2026, 3, 10, 18) });
    expect(again.made).toBeNull();
    const next = await svc.runBackup({ db, dataDir, now: () => at(2026, 3, 11, 9) });
    expect(next.made).not.toBeNull();

    const names = readdirSync(svc.backupFolder(dataDir));
    expect(names.sort()).toEqual([backupFileName(at(2026, 3, 10, 9), "auto"), backupFileName(at(2026, 3, 11, 9), "auto")]);
    const copy = new Database(first.made!, { readonly: true });
    expect(copy.prepare("select v from t").get()).toEqual({ v: "hello" });
    expect(copy.pragma("journal_mode", { simple: true })).toBe("delete");
    copy.close();
    db.close();
  });

  it("discards a copy that fails its integrity check", async () => {
    const { db, dataDir } = source();
    const result = await svc.runBackup({ db, dataDir, now: () => at(2026, 3, 10), check: () => "*** in database main *** Page 2 is never used" });
    expect(result.made).toBeNull();
    expect(result.error).toMatch(/integrity check/);
    expect(readdirSync(svc.backupFolder(dataDir))).toEqual([]);
    db.close();
  });

  it("cleans up to 10 daily and 12 monthly backups, and leaves other files and fresh copies alone", async () => {
    const { db, dataDir } = source();
    const folder = svc.backupFolder(dataDir);
    mkdirSync(folder, { recursive: true });
    for (let i = 1; i < 400; i++) writeFileSync(join(folder, backupFileName(at(2026, 6, 15 - i), "auto")), "");
    const fresh = backupFileName(at(2026, 6, 15, 1), "manual", "before-change");
    const others = ["finance.db.bak-x-20200101-000000", "notes.txt", "skallary-backup-2020-01-01-000000-auto.db.partial"];
    for (const n of [fresh, ...others]) writeFileSync(join(folder, n), "");
    // A loose copy in the data folder itself, as older versions of the manual script made.
    writeFileSync(join(dataDir, "finance.db.bak-manual-20200101-000000"), "");

    const result = await svc.runBackup({ db, dataDir, now: () => at(2026, 6, 15, 12) });
    expect(result.error).toBeNull();
    const left = readdirSync(folder);
    for (const n of [fresh, ...others]) expect(left).toContain(n);
    const backups = left.filter((n) => parseBackupName(n));
    // Today's new one + 9 earlier days + the last day of each of the 11 months before this one + the fresh manual copy.
    expect(backups).toHaveLength(10 + 11 + 1);
    expect(existsSync(join(dataDir, "finance.db.bak-manual-20200101-000000"))).toBe(true);
    db.close();
  });
});

describe("the copy folder", () => {
  it("copies each backup there and cleans up only the app's files in it", async () => {
    const { db, dataDir } = source();
    const copyFolder = mkdtempSync(join(tmpdir(), "fin-backups-usb-"));
    writeFileSync(join(copyFolder, "holiday photo.jpg"), "");
    const old = backupFileName(at(2026, 1, 2), "auto");
    writeFileSync(join(copyFolder, old), "");
    for (let i = 0; i < 12; i++) writeFileSync(join(copyFolder, backupFileName(at(2026, 3, 1 + i), "auto")), "");

    const result = await svc.runBackup({ db, dataDir, now: () => at(2026, 3, 20), copyFolder });
    expect(result.copy).toEqual({ folder: copyFolder, day: "2026-03-20", error: null });
    const left = readdirSync(copyFolder);
    expect(left).toContain(backupFileName(at(2026, 3, 20), "auto"));
    expect(left).toContain("holiday photo.jpg");
    // January's only backup is its newest, so it stays; March 1 and 2 fall outside the 10 newest days.
    expect(left).toContain(old);
    expect(left).not.toContain(backupFileName(at(2026, 3, 1), "auto"));
    db.close();
  });

  it("skips a missing folder for the day and keeps the local backup", async () => {
    const { db, dataDir } = source();
    const gone = join(tmpdir(), `fin-backups-unplugged-${Date.now()}`);
    const result = await svc.runBackup({ db, dataDir, now: () => at(2026, 3, 20), copyFolder: gone });
    expect(result.made).not.toBeNull();
    expect(existsSync(result.made!)).toBe(true);
    expect(result.copy).toEqual({ folder: gone, day: "2026-03-20", error: "folder not found" });
    expect(existsSync(gone)).toBe(false);
    db.close();
  });
});

describe("the running app", () => {
  it("backs up once a day in the background, and records a failed copy for Settings", async () => {
    const { appDataDir, backupWhenDue, backupSettled, getBackupStatus, resetBackupDayForTests } = svc;
    const usb = mkdtempSync(join(tmpdir(), "fin-backups-usb-"));
    svc.setBackupCopyFolder(usb);
    rmSync(usb, { recursive: true });

    backupWhenDue({}, () => at(2026, 4, 1, 8));
    expect(svc.backupInProgress()).toBe(true);
    await backupSettled();
    backupWhenDue({}, () => at(2026, 4, 1, 20));
    await backupSettled();
    expect(svc.backupInProgress()).toBe(false);

    const status = getBackupStatus();
    expect(status.folder).toBe(join(appDataDir(), "backups"));
    expect(status.count).toBe(1);
    expect(status.lastMadeAt).toBe("2026-04-01T08:00:00");
    expect(status.copyStatus).toEqual({ folder: usb, day: "2026-04-01", error: "folder not found" });

    resetBackupDayForTests();
    backupWhenDue({ NODE_ENV: "test" }, () => at(2026, 4, 2));
    expect(svc.backupInProgress()).toBe(false);
  });
});

describe("Settings, Backups", () => {
  it("saves the copy folder, reads it back, and clears it", () => {
    const folder = mkdtempSync(join(tmpdir(), "fin-backups-pick-"));
    svc.setBackupCopyFolder(`  ${folder}  `);
    expect(svc.getBackupCopyFolder()).toBe(folder);
    expect(svc.getBackupStatus().copyFolder).toBe(folder);
    svc.setBackupCopyFolder("");
    expect(svc.getBackupCopyFolder()).toBeNull();
  });

  it("refuses a folder that is not there, a partial path, and the app's own backups folder, saving nothing", () => {
    const folder = mkdtempSync(join(tmpdir(), "fin-backups-pick-"));
    svc.setBackupCopyFolder(folder);
    expect(() => svc.setBackupCopyFolder(join(folder, "missing"))).toThrow(/not found/);
    expect(() => svc.setBackupCopyFolder("Backups")).toThrow(/full path/);
    mkdirSync(svc.backupFolder(svc.appDataDir()), { recursive: true });
    expect(() => svc.setBackupCopyFolder(svc.backupFolder(svc.appDataDir()))).toThrow(/already keeps/);
    expect(svc.getBackupCopyFolder()).toBe(folder);
  });
});

// The manual script writes into the same folder with the same names. It is a Windows tool (it
// refuses elsewhere), so this runs only on Windows with Python installed.
const python = process.platform === "win32" && spawnSync("python", ["--version"]).status === 0;
describe.skipIf(!python)("scripts/backup-db.py", () => {
  const script = fileURLToPath(new URL("../../scripts/backup-db.py", import.meta.url));
  const local = () => {
    const base = mkdtempSync(join(tmpdir(), "fin-backups-py-"));
    mkdirSync(join(base, "finance"));
    const db = new Database(join(base, "finance", "finance.db"));
    db.exec("create table accounts (id); create table transactions (id); create table _migrations (name); insert into _migrations values ('0000_start.sql')");
    db.close();
    return base;
  };

  it("writes a manual copy the app's clean-up recognizes", () => {
    const base = local();
    const run = spawnSync("python", [script, "before-v2"], { env: { ...process.env, LOCALAPPDATA: base }, encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    const names = readdirSync(join(base, "finance", "backups"));
    expect(names).toHaveLength(1);
    expect(parseBackupName(names[0])).toMatchObject({ kind: "manual" });
    expect(names[0]).toMatch(/-manual-before-v2\.db$/);
  });

  it("refuses a label starting with -", () => {
    const base = local();
    const run = spawnSync("python", [script, "--help"], { env: { ...process.env, LOCALAPPDATA: base }, encoding: "utf8" });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/cannot start with "-"/);
    expect(existsSync(join(base, "finance", "backups"))).toBe(false);
    expect(readdirSync(join(base, "finance"))).toEqual(["finance.db"]);
  });
});
