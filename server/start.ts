// server/start.ts
//
// Starting the server once the database has been opened (server/index.ts opens it first,
// so an older database is refused before any port is taken). Kept apart from index.ts so
// a test can start it with its own environment and a stand-in for the network.
import type { Server } from "node:http";
import { buildApp } from "./app.js";
import { recordAutomaticSync } from "./history/recorder.js";
import { openAppWindow } from "./launch.js";
import { autoSyncIfStale, syncInProgress } from "./services/connectorService.js";
import { openRepo } from "./db/openDb.js";
import { appKind, isSampleInstance } from "./instance.js";
import { getLaunchBrowser } from "./services/settingsService.js";
import { backupInProgress, backupSettled, backupWhenDue } from "./services/backupService.js";
import { idleStopMessage, idleStopOffReason, watchForIdle, type AppKind } from "./idleStop.js";

export interface StartOptions {
  port: number;
  env: Record<string, string | undefined>;
  /** The network call the start-up sync uses; tests pass a stub. */
  fetchFn?: typeof fetch;
  /** The idle stop's wait and its way out of the process; tests pass a short one and a stand-in. */
  idleMs?: number;
  exit?: (code: number) => void;
}

export interface Started {
  server: Server;
  sample: boolean;
  /** Settles when the start-up sync has finished, or at once when there is none. */
  startupSync: Promise<void>;
}

export function startServer({ port, env, fetchFn = fetch, idleMs, exit = (code) => process.exit(code) }: StartOptions): Promise<Started> {
  openRepo();
  // Read once, right after the database is opened (amendment B2).
  const sample = isSampleInstance();
  // The saved browser choice, read once before listening.
  const browser = getLaunchBrowser();
  return new Promise((resolve) => {
    // Bind 127.0.0.1 ONLY -- never 0.0.0.0. This is a local-only server for the
    // desktop app's own UI; it must never be reachable from the network.
    const server: Server = buildApp().listen(port, "127.0.0.1", () => {
      const bound = (server.address() as { port: number }).port;
      console.log(`Skallary server on http://127.0.0.1:${bound}${sample ? " (sample data)" : ""}`);
      // Only after the port is actually up -- open the UI in a browser
      // app-window. Best-effort: never crashes the server if no browser found.
      openAppWindow(bound, browser);
      // The daily backup, in the background (server/services/backupService.ts).
      backupWhenDue(env);
      stopWhenIdle(server, appKind(), env, idleMs, exit);
      resolve({ server, sample, startupSync: startupSync(sample, env, fetchFn) });
    });
  });
}

// Stops the server once no app window has asked for anything for a while (server/idleStop.ts).
// Every request counts, the page's heartbeat and the command line's calls alike. A bank sync or
// the daily backup holds the stop. The stop closes the port, lets any backup finish, closes the
// database, then ends the process, so the console window closes.
function stopWhenIdle(server: Server, kind: AppKind, env: Record<string, string | undefined>, idleMs: number | undefined, exit: (code: number) => void): void {
  const off = idleStopOffReason(env);
  if (off) {
    console.log(`Idle stop: ${off}`);
    return;
  }
  const watch = watchForIdle({
    idleMs,
    isBusy: () => syncInProgress() || backupInProgress(),
    onIdle: async () => {
      console.log(idleStopMessage(kind));
      server.close();
      server.closeAllConnections();
      // A backup still writing its copy finishes first; the database stays open until then.
      await backupSettled();
      try {
        openRepo().connection().close();
      } catch (e: unknown) {
        console.error(`Closing the database failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      exit(0);
    },
  });
  server.on("request", (_req, res) => {
    const ended = watch.requestStarted();
    res.once("close", ended);
  });
  server.once("close", () => watch.cancel());
}

// Fire-and-forget sync when the last one is stale. Nothing here blocks the
// UI coming up, and a failure is one log line: the app is still fully
// usable on the data it has, and the Sync button reports the real error.
async function startupSync(sample: boolean, env: Record<string, string | undefined>, fetchFn: typeof fetch): Promise<void> {
  if (sample) {
    console.log("SimpleFIN auto-sync: off for sample data");
    return;
  }
  if (env.FINANCE_NO_AUTOSYNC || env.NODE_ENV === "test") {
    console.log("SimpleFIN auto-sync: disabled");
    return;
  }
  try {
    const summary = await autoSyncIfStale(Date.now, fetchFn);
    if (!summary) {
      console.log("SimpleFIN auto-sync: not due");
      return;
    }
    recordAutomaticSync(summary);
    const reconnect = summary.needsReconnect ? " -- needs reconnect" : "";
    console.log(
      `SimpleFIN auto-sync: ${summary.inserted} new, ${summary.updated} updated, ${summary.retiredPending} pending retired, ${summary.errors.length} errors${reconnect}`
    );
  } catch (e: unknown) {
    console.error(`SimpleFIN auto-sync failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
