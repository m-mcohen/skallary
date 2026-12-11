// src/ui/lib/heartbeat.ts
//
// Tells the server this window is still open. The server stops itself when no window has
// asked it for anything for a while (server/idleStop.ts, IDLE_STOP_MINUTES), so an open
// page, shown or hidden, asks every half minute. A hidden page's timer may be slowed by the
// browser to about once a minute, still well inside the server's wait.
//
// A page can outlive the server, for instance a browser tab that wakes from sleep after the
// server has stopped. One failed ask could be a blip, so the page treats the server as stopped
// only after STOPPED_AFTER_FAILURES failed asks in a row, and as running again as soon as one
// gets through. ServerStoppedNotice (src/ui/ServerStoppedNotice.tsx) shows it.
//
// A sample's answer also names its build. When Start-Sample.cmd rebuilds the sample under an
// open page, a different server answers on the same port; the page then belongs to a sample
// that is gone, so it is marked as replaced for good, and the notice says to use the new tab.

/** How often an open page tells the server it is still open. */
export const HEARTBEAT_MS = 30_000;

/** How many failed asks in a row mean the server has stopped. */
export const STOPPED_AFTER_FAILURES = 2;

let failures = 0;
let stopped = false;
let replaced = false;
let firstBuild: string | null = null;
let reopenWords: string | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function setStopped(next: boolean): void {
  if (stopped === next) return;
  stopped = next;
  notify();
}

/** Compares a health answer's build mark with the first one this page saw. */
function noteBuild(build: unknown): void {
  if (typeof build !== "string" || !build) return;
  if (firstBuild === null) firstBuild = build;
  else if (build !== firstBuild && !replaced) {
    replaced = true;
    notify();
  }
}

/** The server's own words for opening the app again (right for its system), or null before it answered. */
export function reopenInstruction(): string | null {
  return reopenWords;
}

/** True once a different sample build has answered than the one this page started with. */
export function serverReplaced(): boolean {
  return replaced;
}

/** True once the heartbeat has failed STOPPED_AFTER_FAILURES times in a row. */
export function serverStopped(): boolean {
  return stopped;
}

/** Calls `listener` whenever serverStopped() changes; returns a function that stops calling it. */
export function onServerStoppedChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Starts the heartbeat; returns a function that stops it. */
export function startHeartbeat(fetchFn: typeof fetch = fetch): () => void {
  failures = 0;
  setStopped(false);
  replaced = false;
  firstBuild = null;
  reopenWords = null;
  const beat = () => {
    void fetchFn("/api/health", { cache: "no-store" }).then(
      (res) => {
        // Any answer means the server is running.
        failures = 0;
        setStopped(false);
        void Promise.resolve()
          .then(() => res.json())
          .then((body: { build?: unknown; reopen?: unknown } | null) => {
            if (typeof body?.reopen === "string" && body.reopen) reopenWords = body.reopen;
            noteBuild(body?.build);
          }, () => {});
      },
      () => {
        failures++;
        if (failures >= STOPPED_AFTER_FAILURES) setStopped(true);
      },
    );
  };
  const timer = setInterval(beat, HEARTBEAT_MS);
  // Once at once, so a sample page learns which build it belongs to before anything can replace it.
  beat();
  // Coming back to the window counts at once, so a long-hidden page is never the last to know.
  const onVisible = () => {
    if (document.visibilityState === "visible") beat();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
