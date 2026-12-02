// src/ui/BackupSettings.tsx -- Settings, Backups: where the daily backups are kept, the last one,
// how many are kept, and an optional second folder to copy each backup to.
//
// App-specific UI wired to the backup routes (server/api/backupRoutes.ts); built from the app's
// installed @shadcn card, input and button, as the other Settings tabs are.
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import { backupCopyNote, KEEP_DAILY, KEEP_MONTHLY, type BackupCopyStatus } from "../domain/backups";
import { formatShortDate } from "../domain/period";

interface BackupStatus {
  folder: string;
  count: number;
  lastMadeAt: string | null;
  copyFolder: string | null;
  copyStatus: BackupCopyStatus | null;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { credentials: "same-origin", headers: { "Content-Type": "application/json" }, ...init });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Something went wrong. Try again.");
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

/** "2026-03-05T09:14:00" -> "Mar 5 at 9:14 AM" (the year only when it is not this year). */
function whenMade(local: string): string {
  const [day, time] = local.split("T");
  const [h, m] = time.split(":").map(Number);
  return `${formatShortDate(day)} at ${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export default function BackupSettings() {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    call<BackupStatus>("/settings/backups")
      .then((s) => {
        setStatus(s);
        setDraft(s.copyFolder ?? "");
      })
      .catch(() => setError("Could not read the backups. Try again."));
  }, []);

  const save = async (folder: string) => {
    setError(null);
    setMessage(null);
    try {
      const s = await call<BackupStatus>("/settings/backups/copy-folder", { method: "PUT", body: JSON.stringify({ folder }) });
      setStatus(s);
      setDraft(s.copyFolder ?? "");
      setMessage(s.copyFolder ? "Saved. The next daily backup will be copied there too." : "Backups are no longer copied anywhere else.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
    }
  };

  const open = async () => {
    setError(null);
    setMessage(null);
    try {
      await call<void>("/settings/backups/open-folder", { method: "POST" });
      setMessage("The folder is open in a new window.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The folder could not be opened.");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-heading text-base font-semibold">Backups</h2>
        <p className="text-sm text-muted-foreground">
          The app saves a copy of your data once a day, so you can go back to an earlier day if something goes wrong.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Where backups are kept</CardTitle>
          <CardDescription>
            The app keeps the newest backup from each of the {KEEP_DAILY} most recent days it was used, plus one from each of
            the last {KEEP_MONTHLY} months. It deletes older backups it made itself and never touches other files.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {status && (
            <>
              <code className="w-fit max-w-full break-all rounded bg-muted px-1.5 py-0.5 text-xs">{status.folder}</code>
              <p>{status.lastMadeAt ? `Last backup: ${whenMade(status.lastMadeAt)}.` : "No backup yet. The first one is made the next time the app starts."}</p>
              <p>
                {status.count === 1 ? "1 backup kept." : `${status.count} backups kept.`}
              </p>
            </>
          )}
          <div>
            <Button size="sm" variant="outline" onClick={() => void open()}>
              Open the folder
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            <label htmlFor="backup-copy-folder">Also copy backups to:</label>
          </CardTitle>
          <CardDescription>
            Optional. Type or paste the full path of a second place, such as a USB drive, a cloud-synced folder or a network
            drive. After each daily backup, the app copies it there and keeps the same number of copies. If the folder cannot
            be reached that day (say, the USB drive is unplugged), the copy is skipped and the backup on this computer is still
            made. The copy is not encrypted, so pick a folder only you can reach.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <Input
              id="backup-copy-folder"
              className="max-w-md"
              placeholder="For example, E:\Skallary backups"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button size="sm" onClick={() => void save(draft)} disabled={!status || draft.trim() === (status.copyFolder ?? "")}>
              Save
            </Button>
            {status?.copyFolder && (
              <Button size="sm" variant="outline" onClick={() => void save("")}>
                Stop copying
              </Button>
            )}
          </div>
          {status?.copyStatus && (
            <p role={status.copyStatus.error ? "alert" : undefined} className={status.copyStatus.error ? "text-destructive" : "text-muted-foreground"}>
              {backupCopyNote(status.copyStatus, (d) => formatShortDate(d))}
            </p>
          )}
        </CardContent>
      </Card>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
