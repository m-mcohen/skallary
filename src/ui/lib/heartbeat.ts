// src/ui/lib/heartbeat.ts
//
// Tells the server this window is still open. The server stops itself when no window has
// asked it for anything for a while (server/idleStop.ts, IDLE_STOP_MINUTES), so an open
// page, shown or hidden, asks every half minute. A hidden page's timer may be slowed by the
// browser to about once a minute, still well inside the server's wait. A failed ask is
// ignored: the next one tries again.

/** How often an open page tells the server it is still open. */
export const HEARTBEAT_MS = 30_000;

/** Starts the heartbeat; returns a function that stops it. */
export function startHeartbeat(fetchFn: typeof fetch = fetch): () => void {
  const beat = () => {
    void fetchFn("/api/health", { cache: "no-store" }).catch(() => undefined);
  };
  const timer = setInterval(beat, HEARTBEAT_MS);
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
