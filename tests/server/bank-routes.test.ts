import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { BankFeed, SyncSummary } from "../../server/feeds/bankFeed.js";
import { SAMPLE_STAMP_KEY } from "../../src/domain/sample-data.js";

function pretendFeed(over: Partial<BankFeed> = {}): BankFeed & { calls: string[] } {
  const calls: string[] = [];
  const summary: SyncSummary = { inserted: 2, updated: 1, accounts: 1, holdings: 0, errors: [], needsReconnect: false, signInNeeded: [], skipped: 0, retiredPending: 0 };
  return {
    calls, id: "pretend", name: "Pretend Bank Feed",
    state: () => ({ linked: true, lastSyncedAt: "2026-03-01T00:00:00.000Z", earliestBackfilled: "2026-01-01", lastErrors: [], accessLost: false }),
    link: async () => { calls.push("link"); return { alreadyLinked: false }; },
    relink: async () => { calls.push("relink"); },
    unlink: () => { calls.push("unlink"); },
    sync: async () => { calls.push("sync"); return summary; },
    autoSyncDue: () => true,
    resetBackfill: () => { calls.push("reset"); },
    ...over,
  };
}

describe.each([false, true])("bank routes, sample=%s", (sample) => {
  let server: Server;
  let base: string;
  let registry: typeof import("../../server/feeds/registry.js");
  let repo: ReturnType<typeof import("../../server/db/openDb.js").openRepo>;
  const savedLocal = process.env.LOCALAPPDATA;

  beforeAll(async () => {
    vi.resetModules();
    process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-bank-routes-"));
    const { openRepo } = await import("../../server/db/openDb.js");
    repo = openRepo();
    if (sample) repo.setSetting(SAMPLE_STAMP_KEY, "true");
    registry = await import("../../server/feeds/registry.js");
    const { buildApp } = await import("../../server/app.js");
    await new Promise<void>((resolve) => {
      server = buildApp().listen(0, "127.0.0.1", resolve);
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(() => {
    registry.useFeedForTests(null);
    repo.setSimpleFinState({ accessUrl: null, lastSyncedAt: null, earliestBackfilled: null, lastErrors: [] });
  });
  afterEach(() => registry.useFeedForTests(null));
  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    process.env.LOCALAPPDATA = savedLocal;
  });

  const get = async (path: string) => {
    const res = await fetch(`${base}${path}`);
    expect(res.status, path).toBe(200);
    return res.json();
  };
  const post = (path: string, body: unknown = {}) => fetch(`${base}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  if (sample) {
    test("on sample data, bank actions are refused under both names and status still answers", async () => {
      const { SAMPLE_NO_BANK } = await import("../../server/instance.js");
      for (const prefix of ["/api/bank", "/api/simplefin"]) {
        for (const action of ["connect", "reconnect", "disconnect", "sync"]) {
          const res = await post(`${prefix}/${action}`, { confirmed: true });
          expect(res.status, `${prefix}/${action}`).toBe(403);
          expect(await res.json()).toEqual({ ok: false, error: SAMPLE_NO_BANK });
        }
        expect((await fetch(`${base}${prefix}/status`)).status).toBe(200);
      }
    });
  } else {
    test("the old status route answers with exactly the fields it had", async () => {
      expect(Object.keys(await get("/api/simplefin/status")).sort()).toEqual([
        "accessLost", "accountsNeedingType", "connected", "earliestBackfilled", "lastErrors", "lastSyncedAt", "setupTokenPath", "syncing",
      ]);
    });

    test("the new status route adds which feed is linked", async () => {
      const { feed, ...status } = await get("/api/bank/status");
      expect(feed).toEqual({ id: "simplefin", name: "SimpleFIN Bridge" });
      expect(status).toEqual(await get("/api/simplefin/status"));
    });

    test("each bank action answers the same under both names", async () => {
      for (const action of ["connect", "reconnect", "sync"]) {
        const neutral = await post(`/api/bank/${action}`);
        const old = await post(`/api/simplefin/${action}`);
        expect(neutral.status, action).toBe(old.status);
        expect(neutral.status).toBe(400);
        expect(await neutral.text(), action).toBe(await old.text());
      }
      for (const prefix of ["/api/bank", "/api/simplefin"]) {
        const res = await post(`${prefix}/disconnect`);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ ok: false, error: "Confirm that you want to disconnect your banks." });
      }
    });

    test("reset-backfill keeps its old answers under both names", async () => {
      for (const prefix of ["/api/bank", "/api/simplefin"]) {
        const res = await post(`${prefix}/reset-backfill`);
        expect(res.status, prefix).toBe(500);
        expect(res.headers.get("content-type")).toMatch(/^text\/html/);
        await res.text();
      }
      for (const prefix of ["/api/bank", "/api/simplefin"]) {
        repo.setSimpleFinState({ accessUrl: "https://user:pass@bridge.example.test/simplefin", lastSyncedAt: "2026-03-01T00:00:00.000Z", earliestBackfilled: "2026-01-01", lastErrors: [] });
        const res = await post(`${prefix}/reset-backfill`, { days: 30 });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true });
        expect(repo.getSimpleFinState()?.lastSyncedAt).toBeNull();
      }
    });

    test("a pretend feed is reached through the new routes", async () => {
      registry.useFeedForTests(pretendFeed());
      const res = await post("/api/bank/sync");
      expect(res.status).toBe(200);
      expect((await res.json()).summary.inserted).toBe(2);
      expect((await get("/api/bank/status")).feed.id).toBe("pretend");
    });

    test("skl sync uses the neutral route", async () => {
      const { runAppVerb } = await import("../../cli/app-verbs.js");
      const lines: string[] = [];
      await runAppVerb(["sync"], { base, sample: false, dryRun: true, out: (line) => lines.push(line) });
      expect(lines).toEqual(["This was a dry run, so nothing was changed.", "Without --dry-run, the app would ask your bank for new transactions and balances."]);
    });
  }
});
