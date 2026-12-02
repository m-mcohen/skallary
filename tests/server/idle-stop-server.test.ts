// tests/server/idle-stop-server.test.ts
// A real server started the way server/index.ts starts it, with a short idle wait and a
// stand-in for leaving the process. Each test opens its own made-up database folder, because
// the stop closes the database it used.
import { describe, expect, test, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const WAIT = 400;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start(env: Record<string, string | undefined>) {
  vi.resetModules();
  // Left in the temp folder like the other server tests: the open database holds the file on Windows.
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "idle-stop-"));
  const { startServer } = await import("../../server/start.js");
  const exit = vi.fn();
  const started = await startServer({ port: 0, env, idleMs: WAIT, exit, fetchFn: vi.fn() as unknown as typeof fetch });
  const url = `http://127.0.0.1:${(started.server.address() as { port: number }).port}`;
  return { ...started, exit, url };
}

describe("the server's idle stop", () => {
  test("in dev mode it keeps running with no window open", async () => {
    const { server, exit } = await start({ npm_lifecycle_event: "dev" });
    try {
      await pause(3 * WAIT);
      expect(exit).not.toHaveBeenCalled();
      expect(server.listening).toBe(true);
    } finally {
      server.close();
    }
  });

  test("an open window's heartbeat keeps it running; once the asks stop, it closes the port and leaves", async () => {
    const { server, exit, url } = await start({});
    try {
      for (let i = 0; i < 8; i++) {
        expect((await fetch(`${url}/api/health`)).status).toBe(200);
        await pause(WAIT / 4);
      }
      expect(exit).not.toHaveBeenCalled();
      await pause(3 * WAIT);
      expect(exit).toHaveBeenCalledExactlyOnceWith(0);
      expect(server.listening).toBe(false);
      const { openRepo } = await import("../../server/db/openDb.js");
      expect(openRepo().connection().open).toBe(false);
    } finally {
      server.close();
    }
  });
});
