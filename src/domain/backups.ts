// src/domain/backups.ts -- the app's own database backups: their file names, which ones to keep,
// and the "Also copy backups to" setting. Pure: no files are read or written here.
//
// Every backup the app makes (and every copy scripts/backup-db.py makes before a change) is named
//   skallary-backup-YYYY-MM-DD-HHMMSS-auto.db             (the daily backup)
//   skallary-backup-YYYY-MM-DD-HHMMSS-manual.db           (a copy made by hand)
//   skallary-backup-YYYY-MM-DD-HHMMSS-manual-<label>.db   (a copy made by hand, with a label)
// in local time. Retention only ever looks at names that match this pattern exactly, so it can
// never pick up a file the app did not make.

export const BACKUP_FOLDER_NAME = "backups";
export const KEEP_DAILY = 10;
export const KEEP_MONTHLY = 12;
/** A copy this young is never deleted, so a fresh copy made before a change cannot vanish at once. */
export const KEEP_YOUNGER_THAN_MS = 24 * 60 * 60 * 1000;

const NAME = /^skallary-backup-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})-(auto|manual(?:-[A-Za-z0-9][A-Za-z0-9_-]{0,39})?)\.db$/;
/** The label a manual copy may carry: letters, digits, "-" and "_", starting with a letter or digit. */
export const BACKUP_LABEL = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;

export interface BackupFile {
  name: string;
  /** Local time from the name. */
  madeAt: Date;
  /** "YYYY-MM-DD" from the name. */
  day: string;
  /** "YYYY-MM" from the name. */
  month: string;
  kind: "auto" | "manual";
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** The name for a backup made at `when` (local time). */
export function backupFileName(when: Date, kind: "auto" | "manual", label?: string): string {
  if (label !== undefined && !BACKUP_LABEL.test(label)) throw new Error("A backup label uses letters, digits, - and _ only, and starts with a letter or digit.");
  const stamp = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}`;
  return `skallary-backup-${stamp}-${kind}${label ? `-${label}` : ""}.db`;
}

/** The backup a file name stands for, or null when the app did not make it. */
export function parseBackupName(name: string): BackupFile | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const madeAt = new Date(y, mo - 1, d, h, mi, s);
  // Refuse impossible dates (Feb 31 would roll over into March).
  if (madeAt.getFullYear() !== y || madeAt.getMonth() !== mo - 1 || madeAt.getDate() !== d || h > 23 || mi > 59 || s > 59) return null;
  return { name, madeAt, day: `${m[1]}-${m[2]}-${m[3]}`, month: `${m[1]}-${m[2]}`, kind: m[7] === "auto" ? "auto" : "manual" };
}

/**
 * Which of `names` to delete. Only names that parse as app backups are ever returned.
 * Kept: the newest backup of each of the 10 newest days that have one; the newest backup of each
 * of the last 12 calendar months (this month and the 11 before it); and anything made in the
 * last 24 hours (or dated in the future). Everything else that the app made is returned.
 */
export function backupsToDelete(names: readonly string[], now: Date): string[] {
  const files = names.map(parseBackupName).filter((f): f is BackupFile => f !== null);
  files.sort((a, b) => b.madeAt.getTime() - a.madeAt.getTime() || (a.name < b.name ? 1 : -1));
  const keep = new Set<string>();

  const days = new Set<string>();
  for (const f of files) {
    if (days.has(f.day)) continue;
    if (days.size >= KEEP_DAILY) break;
    days.add(f.day);
    keep.add(f.name);
  }

  const months = new Set<string>();
  for (let i = 0; i < KEEP_MONTHLY; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.add(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  }
  const monthSeen = new Set<string>();
  for (const f of files) {
    if (!months.has(f.month) || monthSeen.has(f.month)) continue;
    monthSeen.add(f.month);
    keep.add(f.name);
  }

  for (const f of files) {
    if (now.getTime() - f.madeAt.getTime() < KEEP_YOUNGER_THAN_MS) keep.add(f.name);
  }
  return files.filter((f) => !keep.has(f.name)).map((f) => f.name);
}

/** True when a backup made automatically on `day` ("YYYY-MM-DD") is among `names`. */
export function hasAutoBackupOn(names: readonly string[], day: string): boolean {
  return names.some((n) => {
    const f = parseBackupName(n);
    return f !== null && f.kind === "auto" && f.day === day;
  });
}

// --- The "Also copy backups to" setting ---

export const BACKUP_COPY_FOLDER_KEY = "backup_copy_folder";
export const BACKUP_COPY_STATUS_KEY = "backup_copy_status";

/** How the last copy to the chosen folder went: the folder, the local day, and why it failed (null: it worked). */
export interface BackupCopyStatus {
  folder: string;
  day: string;
  error: string | null;
}

/**
 * The folder as typed, cleaned: a full path (a drive letter like D:\, a network path like
 * \\server\share, or a path starting with /), or null to stop copying. A plain message when it is not.
 */
export function cleanBackupCopyFolder(raw: unknown): string | null | { error: string } {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") return { error: "The folder is a path, such as D:\\Backups." };
  const v = raw.trim();
  if (v === "") return null;
  if (v.length > 500) return { error: "That path is too long." };
  if (!/^([A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+|\/)/.test(v)) {
    return { error: "Type the folder's full path, starting with a drive letter (such as D:\\Backups) or \\\\ for a network folder." };
  }
  return v;
}

/** The plain note Settings shows about the last copy, e.g. "Last copy to E:\Backups failed on Mar 5: folder not found." */
export function backupCopyNote(status: BackupCopyStatus, formatDay: (dayIso: string) => string): string {
  return status.error
    ? `Last copy to ${status.folder} failed on ${formatDay(status.day)}: ${status.error}. The backup on this computer was still made.`
    : `Last copied to ${status.folder} on ${formatDay(status.day)}.`;
}

export function backupCopyStatusFromSetting(raw: string | null): BackupCopyStatus | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<BackupCopyStatus>;
    if (typeof v.folder !== "string" || typeof v.day !== "string") return null;
    return { folder: v.folder, day: v.day, error: typeof v.error === "string" ? v.error : null };
  } catch {
    return null;
  }
}
