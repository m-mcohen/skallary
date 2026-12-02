// tests/server/idle-stop-backup.test.ts
// The idle stop must not end the process while the daily backup is still writing its copy:
// a half-written backup would be left behind and the database closed under it. The backup
// service is replaced by a stand-in whose "in progress" flag and "settled" promise the test
// controls; the clock is fake, so the waits take no real time.
import { afterEach, describe, expect, test, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const backup = vi.hoisted(() => ({
  inProgress: false,
  settled: Promise.resolve() as Promise<void>,
}));

vi.mock("../../server/services/backupService.js", () => ({
  backupWhenDue: () => {},
  backupInProgress: () => backup.inProgress,
  backupSettled: () => backup.settled,
}));

const WAIT = 1_000;

async function start() {
  vi.resetModules();
  // Left in the temp folder like the other server tests: the open database holds the file on Windows.
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "idle-stop-backup-"));
  const { startServer } = await import("../../server/start.js");
  const { BUSY_RECHECK_MS } = await import("../../server/idleStop.js");
  const exit = vi.fn();
  // Before the start, so the idle wait itself runs on the fake clock.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const started = await startServer({ port: 0, env: {}, idleMs: WAIT, exit, fetchFn: vi.fn() as unknown as typeof fetch });
  return { ...started, exit, BUSY_RECHECK_MS };
}

afterEach(() => {
  vi.useRealTimers();
  backup.inProgress = false;
  backup.settled = Promise.resolve();
});

describe("the idle stop and the daily backup", () => {
  test("a backup in progress holds the stop until it has finished", async () => {
    const { server, exit, BUSY_RECHECK_MS } = await start();
    try {
      backup.inProgress = true;
      // The idle wait runs out, and the stop keeps checking again while the backup runs.
      await vi.advanceTimersByTimeAsync(WAIT + 3 * BUSY_RECHECK_MS);
      expect(exit).not.toHaveBeenCalled();
      expect(server.listening).toBe(true);

      backup.inProgress = false;
      await vi.advanceTimersByTimeAsync(BUSY_RECHECK_MS);
      expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    } finally {
      server.close();
    }
  });

  test("the stop waits for the backup to settle before it closes the database and leaves", async () => {
    const { server, exit } = await start();
    let finish!: () => void;
    backup.settled = new Promise<void>((r) => (finish = r));
    try {
      await vi.advanceTimersByTimeAsync(WAIT);
      expect(exit).not.toHaveBeenCalled();
      const { openRepo } = await import("../../server/db/openDb.js");
      expect(openRepo().connection().open).toBe(true);

      finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(exit).toHaveBeenCalledExactlyOnceWith(0);
      expect(openRepo().connection().open).toBe(false);
    } finally {
      server.close();
    }
  });
});
