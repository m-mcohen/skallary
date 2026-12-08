// tests/server/idle-stop.test.ts
// The server stops itself once no app window has been open for IDLE_STOP_MINUTES
// (server/idleStop.ts). The wait is driven by fake timers here; idle-stop-server.test.ts
// starts a real server with a short wait.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { BUSY_RECHECK_MS, IDLE_STOP_MINUTES, IDLE_STOP_MS, idleStopMessage, idleStopOffReason, watchForIdle } from "../../server/idleStop.js";
import { HEARTBEAT_MS } from "../../src/ui/lib/heartbeat.js";

const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function watch(isBusy: () => boolean = () => false) {
  const onIdle = vi.fn();
  return { onIdle, w: watchForIdle({ isBusy, onIdle }) };
}

describe("the idle stop", () => {
  test("is ten minutes, and an open page asks well inside it", () => {
    expect(IDLE_STOP_MINUTES).toBe(10);
    expect(IDLE_STOP_MS).toBe(10 * MINUTE);
    // A hidden page's timer can be slowed to once a minute; that still leaves several asks per wait.
    expect(Math.max(HEARTBEAT_MS, MINUTE) * 5).toBeLessThanOrEqual(IDLE_STOP_MS);
  });

  test("a server that no window ever reaches stops on the same timer, from start", () => {
    const { onIdle } = watch();
    vi.advanceTimersByTime(IDLE_STOP_MS - 1);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  test("an open window's heartbeat keeps it running; ten minutes after the last one it stops", () => {
    const { onIdle, w } = watch();
    // A window open for an hour, asking every half minute.
    for (let t = 0; t < 60 * MINUTE; t += HEARTBEAT_MS) {
      vi.advanceTimersByTime(HEARTBEAT_MS);
      w.requestStarted()();
    }
    expect(onIdle).not.toHaveBeenCalled();
    // The window closes: the asks stop.
    vi.advanceTimersByTime(IDLE_STOP_MS - 1);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
    // Once only.
    vi.advanceTimersByTime(3 * IDLE_STOP_MS);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  test("a request still being answered holds the stop until it ends, and its end counts as activity", () => {
    const { onIdle, w } = watch();
    const ended = w.requestStarted();
    vi.advanceTimersByTime(3 * IDLE_STOP_MS);
    expect(onIdle).not.toHaveBeenCalled();
    ended();
    ended(); // Answered and then closed: counted once.
    vi.advanceTimersByTime(IDLE_STOP_MS - 1);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  test("a bank sync in progress holds the stop; it stops a few seconds after the sync ends", () => {
    let syncing = true;
    const { onIdle } = watch(() => syncing);
    vi.advanceTimersByTime(IDLE_STOP_MS + 5 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
    syncing = false;
    vi.advanceTimersByTime(BUSY_RECHECK_MS);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  test("a cancelled watch never stops", () => {
    const { onIdle, w } = watch();
    w.cancel();
    w.touch();
    vi.advanceTimersByTime(3 * IDLE_STOP_MS);
    expect(onIdle).not.toHaveBeenCalled();
  });

  test("is off in dev mode, under tests, and when FINANCE_NO_IDLE_STOP is set; on for the app and the sample", () => {
    expect(idleStopOffReason({ npm_lifecycle_event: "dev" })).toMatch(/dev/);
    expect(idleStopOffReason({ NODE_ENV: "test" })).toMatch(/test/);
    expect(idleStopOffReason({ FINANCE_NO_IDLE_STOP: "1" })).toMatch(/FINANCE_NO_IDLE_STOP/);
    expect(idleStopOffReason({})).toBeNull();
    expect(idleStopOffReason({ npm_lifecycle_event: "start" })).toBeNull();
    // The environment scripts/start-sample.cmd gives the sample's server.
    expect(idleStopOffReason({ FINANCE_PORT: "4330", FINANCE_NO_AUTOSYNC: "1", FINANCE_NO_OPEN: "1" })).toBeNull();
  });

  test("says in plain words why it stopped and how to open it again", () => {
    expect(idleStopMessage("app", "win32")).toBe("No app window open for 10 minutes; Skallary stopped. Open it again from the Start menu.");
    expect(idleStopMessage("walkthrough-sample", "win32")).toBe("No app window open for 10 minutes; Skallary sample stopped. Open it again with Start-Sample.cmd.");
    // The filled sample reopens as the filled sample, not as a fresh walk-through.
    expect(idleStopMessage("filled-sample", "win32")).toBe("No app window open for 10 minutes; Skallary sample stopped. Open it again with Start-Sample.cmd --filled.");
    // A Mac or Linux has no Start menu entry: the app starts from start.sh in a terminal.
    for (const platform of ["darwin", "linux"] as const) {
      expect(idleStopMessage("app", platform)).toBe("No app window open for 10 minutes; Skallary stopped. Open it again with start.sh.");
      expect(idleStopMessage("walkthrough-sample", platform)).toBe("No app window open for 10 minutes; Skallary sample stopped. Open it again with start-sample.sh.");
      expect(idleStopMessage("filled-sample", platform)).toBe("No app window open for 10 minutes; Skallary sample stopped. Open it again with start-sample.sh --filled.");
    }
  });
});
