// server/api/backupRoutes.ts -- Settings, Backups: where backups are kept, the last one, and the
// "Also copy backups to" folder. Mounted from routes.ts; also starts the daily backup when it is due.
import { Router } from "express";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { appDataDir, backupFolder, backupWhenDue, getBackupStatus, setBackupCopyFolder } from "../services/backupService.js";

export function backupRoutes(): Router {
  const r = Router();

  // The first request of a new day starts that day's backup in the background; it never waits.
  r.use((_req, _res, next) => {
    backupWhenDue();
    next();
  });

  r.get("/settings/backups", (_req, res) => res.json(getBackupStatus()));
  r.put("/settings/backups/copy-folder", (req, res) => {
    try {
      setBackupCopyFolder(req.body?.folder);
      res.status(200).json(getBackupStatus());
    } catch (e) {
      res.status(400).json({ error: String(e instanceof Error ? e.message : e) });
    }
  });

  // Opens the app's own backups folder in File Explorer. Only that folder, only on Windows.
  r.post("/settings/backups/open-folder", (_req, res) => {
    if (process.platform !== "win32") {
      res.status(400).json({ error: "Opening the folder works on Windows only. The path is shown on this screen." });
      return;
    }
    const folder = backupFolder(appDataDir());
    try {
      mkdirSync(folder, { recursive: true });
      const child = spawn("explorer.exe", [folder], { detached: true, stdio: "ignore" });
      child.on("error", () => {});
      child.unref();
      res.status(204).end();
    } catch (e) {
      res.status(400).json({ error: String(e instanceof Error ? e.message : e) });
    }
  });

  return r;
}
