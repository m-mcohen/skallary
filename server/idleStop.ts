import { sampleStartFile } from "./platform.js";
// server/idleStop.ts
//
// The server stops itself once no app window has been open for a while, so closing the last
// window does not leave the app running in the background. An open page asks the server for
// /api/heartbeat every half minute, even when hidden (src/ui/lib/heartbeat.ts), and every
// request counts as activity, including the command-line verbs that talk to the running app.
// When nothing has asked for IDLE_STOP_MINUTES, the server stops, but never while a request
// is still being answered, a bank sync is running or the daily backup is being made: it checks
// again a few seconds later.
// A server that no window ever reaches (the browser failed to open) stops on the same timer.

/** How long the server waits with no app window open before it stops. The one place to change it. */
export const IDLE_STOP_MINUTES = 10;
export const IDLE_STOP_MS = IDLE_STOP_MINUTES * 60_000;

/** How soon a stop that had to wait for a sync or a save checks again. */
export const BUSY_RECHECK_MS = 5_000;

/**
 * Why the idle stop is off, or null when it is on. Off in tests, under `npm run dev` (npm names
 * the script it runs in npm_lifecycle_event), and whenever FINANCE_NO_IDLE_STOP is set.
 */
export function idleStopOffReason(env: Record<string, string | undefined>): string | null {
  if (env.FINANCE_NO_IDLE_STOP) return "off (FINANCE_NO_IDLE_STOP is set)";
  if (env.NODE_ENV === "test") return "off under tests";
  if (env.npm_lifecycle_event === "dev") return "off in dev mode";
  return null;
}

export interface IdleWatch {
  /** Something asked the server for something: start the wait again. */
  touch(): void;
  /** A request has started. Call the returned function once it has been answered or dropped. */
  requestStarted(): () => void;
  /** Stop watching, for good. */
  cancel(): void;
}

export interface IdleWatchOptions {
  /** True while a bank sync (or a Reconnect) or the daily backup is running. */
  isBusy: () => boolean;
  /** Called once, when the wait has run out and nothing is in progress. */
  onIdle: () => void;
  idleMs?: number;
}

/** Starts the wait at once, so a server no window ever reaches stops on the same timer. */
export function watchForIdle({ isBusy, onIdle, idleMs = IDLE_STOP_MS }: IdleWatchOptions): IdleWatch {
  let openRequests = 0;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const arm = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(check, ms);
    // The timer alone never keeps the process running; the listening server does.
    timer.unref?.();
  };
  const check = () => {
    if (done) return;
    if (openRequests > 0 || isBusy()) {
      arm(BUSY_RECHECK_MS);
      return;
    }
    done = true;
    onIdle();
  };
  const touch = () => {
    if (!done) arm(idleMs);
  };

  arm(idleMs);
  return {
    touch,
    requestStarted() {
      openRequests++;
      touch();
      let ended = false;
      return () => {
        if (ended) return;
        ended = true;
        openRequests--;
        // A long request (a sync clicked in the window) counts as activity until it ends.
        touch();
      };
    },
    cancel() {
      done = true;
      clearTimeout(timer);
    },
  };
}

/** Which app this server is: the household's own, the filled sample, or the walk-through sample. */
export type AppKind = "app" | "filled-sample" | "walkthrough-sample";

/** How to open the app again after it stopped; the page shows the same words (sent in /api/health). */
export function reopenInstruction(kind: AppKind, platform: NodeJS.Platform = process.platform): string {
  // Windows installs a Start menu entry; a Mac or Linux starts the app with start.sh.
  // The filled sample keeps --filled, so reopening it does not start a fresh walk-through instead.
  if (kind !== "app") return `Open it again with ${sampleStartFile(platform)}${kind === "filled-sample" ? " --filled" : ""}.`;
  return platform === "win32" ? "Open it again from the Start menu." : "Open it again with start.sh.";
}

/** The line the server prints as it stops. */
export function idleStopMessage(kind: AppKind, platform: NodeJS.Platform = process.platform): string {
  return `No app window open for ${IDLE_STOP_MINUTES} minutes; Skallary${kind === "app" ? "" : " sample"} stopped. ${reopenInstruction(kind, platform)}`;
}
