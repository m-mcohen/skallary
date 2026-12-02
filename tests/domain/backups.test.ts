// tests/domain/backups.test.ts -- backup names and which backups the clean-up keeps.
import { describe, expect, it } from "vitest";
import {
  backupCopyNote, backupFileName, backupsToDelete, cleanBackupCopyFolder, hasAutoBackupOn, parseBackupName,
} from "../../src/domain/backups";

const at = (y: number, m: number, d: number, h = 3, mi = 0, s = 0) => new Date(y, m - 1, d, h, mi, s);

describe("backup names", () => {
  it("round-trips a name and reads its kind", () => {
    const name = backupFileName(at(2026, 6, 5, 14, 7, 9), "auto");
    expect(name).toBe("skallary-backup-2026-06-05-140709-auto.db");
    expect(parseBackupName(name)).toMatchObject({ day: "2026-06-05", month: "2026-06", kind: "auto" });
    expect(parseBackupName("skallary-backup-2026-06-05-140709-manual-before-v2.db")?.kind).toBe("manual");
  });

  it("matches only the app's own names", () => {
    for (const other of [
      "finance.db",
      "finance.db.bak-manual-20260101-120000",
      "skallary-backup-2026-06-05-140709-auto.db.partial",
      "skallary-backup-2026-06-05-140709-other.db",
      "skallary-backup-2026-02-31-000000-auto.db",
      "skallary-backup-2026-06-05-140709-manual--help.db",
      "copy of skallary-backup-2026-06-05-140709-auto.db",
    ]) {
      expect(parseBackupName(other)).toBeNull();
    }
  });

  it("refuses a label that starts with -", () => {
    expect(() => backupFileName(at(2026, 1, 1), "manual", "--help")).toThrow();
  });
});

describe("which backups are kept", () => {
  const now = at(2026, 6, 15, 12);
  // One daily backup at 3:00 for 400 days, ending today.
  const daily: string[] = [];
  for (let i = 0; i < 400; i++) daily.push(backupFileName(at(2026, 6, 15 - i), "auto"));

  it("keeps the 10 newest days and the newest of each of the last 12 months", () => {
    const deleted = new Set(backupsToDelete(daily, now));
    const kept = daily.filter((n) => !deleted.has(n)).sort();
    const tenDays = Array.from({ length: 10 }, (_, i) => backupFileName(at(2026, 6, 15 - i), "auto"));
    // This month's newest is today's, already one of the ten; the 11 months before it each keep their last day.
    const lastDays = [
      at(2025, 7, 31), at(2025, 8, 31), at(2025, 9, 30), at(2025, 10, 31), at(2025, 11, 30), at(2025, 12, 31),
      at(2026, 1, 31), at(2026, 2, 28), at(2026, 3, 31), at(2026, 4, 30), at(2026, 5, 31),
    ].map((d) => backupFileName(d, "auto"));
    expect(kept).toEqual([...tenDays, ...lastDays].sort());
    expect(kept).toHaveLength(21);
  });

  it("counts a copy made by hand like any other, but never deletes one made in the last 24 hours", () => {
    const freshManual = backupFileName(at(2026, 6, 15, 11), "manual", "before-change"); // an hour old, not the day's newest
    const laterAuto = backupFileName(at(2026, 6, 15, 11, 30), "auto");
    const oldManual = backupFileName(at(2026, 5, 20, 1), "manual"); // a month old, not the day's newest
    const deleted = backupsToDelete([...daily, freshManual, laterAuto, oldManual], now);
    expect(deleted).not.toContain(freshManual);
    expect(deleted).not.toContain(laterAuto);
    expect(deleted).toContain(oldManual);
  });

  it("never returns a name the app did not make", () => {
    const others = ["finance.db.bak-x-20200101-000000", "notes.txt", "skallary-backup-2020-01-01-000000-auto.db.partial"];
    const deleted = backupsToDelete([...daily, ...others], now);
    for (const o of others) expect(deleted).not.toContain(o);
    expect(deleted.length).toBeGreaterThan(0);
  });

  it("tells whether today's automatic backup exists", () => {
    expect(hasAutoBackupOn(daily, "2026-06-15")).toBe(true);
    expect(hasAutoBackupOn([backupFileName(at(2026, 6, 16), "manual")], "2026-06-16")).toBe(false);
  });
});

describe("the copy folder setting", () => {
  it("takes a full path or nothing", () => {
    expect(cleanBackupCopyFolder("  D:\\Backups ")).toBe("D:\\Backups");
    expect(cleanBackupCopyFolder("\\\\nas\\share\\money")).toBe("\\\\nas\\share\\money");
    expect(cleanBackupCopyFolder("")).toBeNull();
    expect(cleanBackupCopyFolder(null)).toBeNull();
    expect(cleanBackupCopyFolder("Backups")).toHaveProperty("error");
    expect(cleanBackupCopyFolder(42)).toHaveProperty("error");
  });

  it("says plainly when the last copy failed", () => {
    const folder = "E:\\Backups";
    expect(backupCopyNote({ folder, day: "2026-03-05", error: "folder not found" }, () => "Mar 5")).toBe(
      "Last copy to E:\\Backups failed on Mar 5: folder not found. The backup on this computer was still made.",
    );
    expect(backupCopyNote({ folder, day: "2026-03-05", error: null }, () => "Mar 5")).toBe("Last copied to E:\\Backups on Mar 5.");
  });
});
