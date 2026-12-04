import { afterEach, beforeAll, expect, test } from "vitest";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BankFeed, SyncSummary } from "../../server/feeds/bankFeed.js";

let registry: typeof import("../../server/feeds/registry.js");
let connector: typeof import("../../server/services/connectorService.js");
beforeAll(async () => {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-feed-"));
  registry = await import("../../server/feeds/registry.js");
  connector = await import("../../server/services/connectorService.js");
});
afterEach(() => registry?.useFeedForTests(null));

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

test("the status comes from the feed that is linked", () => {
  registry.useFeedForTests(pretendFeed());
  expect(connector.getStatus()).toMatchObject({ connected: true, lastSyncedAt: "2026-03-01T00:00:00.000Z", earliestBackfilled: "2026-01-01", accessLost: false, syncing: false });
});

test("two syncs at once run the feed once", async () => {
  const feed = pretendFeed();
  registry.useFeedForTests(feed);
  const [a, b] = await Promise.all([connector.sync(), connector.sync()]);
  expect(feed.calls.filter((c) => c === "sync")).toHaveLength(1);
  expect(a).toBe(b);
});

test("a sync waits for a reconnect under way", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const feed = pretendFeed({ relink: async () => { feed.calls.push("relink"); await gate; } });
  registry.useFeedForTests(feed);
  const reconnecting = connector.reconnect();
  const syncing = connector.sync();
  try { expect(feed.calls).toEqual(["relink"]); }
  finally { release(); await Promise.allSettled([reconnecting, syncing]); }
  await Promise.all([reconnecting, syncing]);
  expect(feed.calls).toEqual(["relink", "sync"]);
});

test("a disconnect waits for a sync under way", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const feed = pretendFeed();
  const original = feed.sync;
  feed.sync = async (repo, deps) => { const result = await original(repo, deps); await gate; return result; };
  registry.useFeedForTests(feed);
  const syncing = connector.sync();
  const disconnecting = connector.disconnect();
  try { expect(feed.calls).toEqual(["sync"]); }
  finally { release(); await Promise.allSettled([syncing, disconnecting]); }
  await Promise.all([syncing, disconnecting]);
  expect(feed.calls).toEqual(["sync", "unlink"]);
});

test("the start-up sync asks the feed whether it is due", async () => {
  const feed = pretendFeed({ autoSyncDue: () => false });
  registry.useFeedForTests(feed);
  expect(await connector.autoSyncIfStale()).toBeNull();
  expect(feed.calls).not.toContain("sync");
});

test("with no feed set for tests, the feed is SimpleFIN", () => {
  registry.useFeedForTests(null);
  expect(registry.activeFeed().id).toBe("simplefin");
  expect(registry.activeFeed().name).toBe("SimpleFIN Bridge");
});

test("no cast hides the repository's type", () => {
  const files = ["server/services/connectorService.ts", ...readdirSync("server/feeds").map((f) => join("server/feeds", f))];
  for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/as never|as any|as unknown as/);
});
