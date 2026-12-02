// tests/server/data-folder.test.ts -- the server and the CLI open the folder the rule picks.
// An existing copy set up before the rename (finance\finance.db) keeps being opened in place;
// a fresh machine gets skallary\finance.db. LOCALAPPDATA points at a made-up folder inside the
// system temp folder each time, and the server modules are loaded afresh for each case.
import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { NodeRepository } from "../../src/data/repo.node.js";
import { demoAccounts } from "../demo";

const MARKER = "made_up_marker";

/** A made-up base folder holding an existing database under `folder`, carrying `marker`. */
function existingInstall(folder: string, marker: string): string {
  const base = mkdtempSync(join(tmpdir(), "fin-data-folder-"));
  mkdirSync(join(base, folder));
  const repo = new NodeRepository(join(base, folder, "finance.db"));
  repo.setSetting(MARKER, marker);
  repo.connection().close();
  return base;
}

async function serverModules(base: string) {
  vi.resetModules();
  process.env.LOCALAPPDATA = base;
  const { dbPath, openRepo } = await import("../../server/db/openDb.js");
  const { setupTokenPath } = await import("../../server/services/connectorService.js");
  return { dbPath, openRepo, setupTokenPath };
}

describe("the server's data folder", () => {
  const saved = process.env.LOCALAPPDATA;
  afterEach(() => { process.env.LOCALAPPDATA = saved; });

  it("keeps an existing finance folder in use, unchanged, and makes no skallary folder", async () => {
    const base = existingInstall("finance", "from-the-old-folder");
    const before = readdirSync(join(base, "finance")).sort();
    const { dbPath, openRepo, setupTokenPath } = await serverModules(base);
    expect(dbPath()).toBe(join(base, "finance", "finance.db"));
    expect(openRepo().getSetting(MARKER)).toBe("from-the-old-folder");
    expect(setupTokenPath()).toBe(join(base, "finance", "simplefin-token.txt"));
    expect(existsSync(join(base, "skallary"))).toBe(false);
    expect(readdirSync(base)).toEqual(["finance"]);
    // Opening adds SQLite's own side files at most; the database is where it was.
    expect(readdirSync(join(base, "finance")).filter((f) => !before.includes(f)).every((f) => /^finance\.db-(wal|shm)$/.test(f))).toBe(true);
  });

  it("puts a fresh install's database and token in skallary", async () => {
    const base = mkdtempSync(join(tmpdir(), "fin-data-folder-"));
    const { dbPath, openRepo, setupTokenPath } = await serverModules(base);
    expect(dbPath()).toBe(join(base, "skallary", "finance.db"));
    openRepo();
    expect(existsSync(join(base, "skallary", "finance.db"))).toBe(true);
    expect(dirname(setupTokenPath())).toBe(join(base, "skallary"));
    expect(existsSync(join(base, "finance"))).toBe(false);
  });

  it("prefers skallary when both folders hold a database", async () => {
    const base = existingInstall("finance", "old");
    mkdirSync(join(base, "skallary"));
    const repo = new NodeRepository(join(base, "skallary", "finance.db"));
    repo.setSetting(MARKER, "new");
    repo.connection().close();
    const { openRepo, setupTokenPath } = await serverModules(base);
    expect(openRepo().getSetting(MARKER)).toBe("new");
    expect(dirname(setupTokenPath())).toBe(join(base, "skallary"));
  });
});

describe("the CLI's data folder", () => {
  it("reads an existing finance folder's database when no --db is given", () => {
    const base = existingInstall("finance", "unused");
    const [account] = demoAccounts();
    const seeded = new NodeRepository(join(base, "finance", "finance.db"));
    seeded.upsertAccounts([account]);
    seeded.connection().close();
    const out = execFileSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "account", "list", "--json"], {
      encoding: "utf8", env: { ...process.env, LOCALAPPDATA: base },
    });
    expect(JSON.parse(out).map((a: { id: string }) => a.id)).toEqual([account.id]);
    expect(existsSync(join(base, "skallary"))).toBe(false);
  });
});
