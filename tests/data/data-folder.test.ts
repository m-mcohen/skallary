// tests/data/data-folder.test.ts -- which folder holds the app's data.
// Every case runs in a made-up base folder inside the system temp folder; the real
// LOCALAPPDATA is never read or written.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appDataBase, dataFolder, dbFile, possibleDbFiles } from "../../src/data/data-folder.node.js";

let base: string;
beforeEach(() => { base = mkdtempSync(join(tmpdir(), "data-folder-")); });
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

/** A made-up database file (the rule only looks for the file, not inside it). */
function putDb(folder: string): void {
  mkdirSync(join(base, folder), { recursive: true });
  writeFileSync(join(base, folder, "finance.db"), "");
}

describe("the data folder rule", () => {
  it("uses skallary on a fresh machine", () => {
    expect(dataFolder(base)).toBe(join(base, "skallary"));
    expect(dbFile(base)).toBe(join(base, "skallary", "finance.db"));
  });

  it("keeps using finance when only finance holds a database", () => {
    putDb("finance");
    expect(dataFolder(base)).toBe(join(base, "finance"));
    expect(dbFile(base)).toBe(join(base, "finance", "finance.db"));
  });

  it("keeps using finance when a skallary folder exists without a database", () => {
    putDb("finance");
    mkdirSync(join(base, "skallary"));
    writeFileSync(join(base, "skallary", "simplefin-token.txt"), "invented");
    expect(dataFolder(base)).toBe(join(base, "finance"));
  });

  it("uses skallary when both folders hold a database", () => {
    putDb("finance");
    putDb("skallary");
    expect(dataFolder(base)).toBe(join(base, "skallary"));
  });

  it("uses skallary when a finance folder exists without a database", () => {
    mkdirSync(join(base, "finance"));
    expect(dataFolder(base)).toBe(join(base, "skallary"));
  });

  it("creates, moves and renames nothing when it decides", () => {
    putDb("finance");
    const before = readdirSync(base);
    dataFolder(base);
    dbFile(base);
    expect(readdirSync(base)).toEqual(before);
    expect(existsSync(join(base, "finance", "finance.db"))).toBe(true);
    expect(existsSync(join(base, "skallary"))).toBe(false);
  });

  it("names both places a guard must refuse", () => {
    expect(possibleDbFiles(base)).toEqual([join(base, "skallary", "finance.db"), join(base, "finance", "finance.db")]);
  });
});

describe("the base folder", () => {
  it("follows LOCALAPPDATA, then HOME", () => {
    vi.stubEnv("LOCALAPPDATA", base);
    expect(appDataBase()).toBe(base);
    putDb("finance");
    expect(dbFile()).toBe(join(base, "finance", "finance.db"));
    vi.stubEnv("LOCALAPPDATA", "");
    vi.stubEnv("XDG_DATA_HOME", "");
    vi.stubEnv("HOME", join(base, "home"));
    // Windows uses HOME itself; a Mac and Linux use the system's data place inside it.
    const home = process.platform === "win32" ? join(base, "home")
      : process.platform === "darwin" ? join(base, "home", "Library", "Application Support") : join(base, "home", ".local", "share");
    expect(appDataBase()).toBe(home);
    expect(dbFile()).toBe(join(home, "skallary", "finance.db"));
  });
});
