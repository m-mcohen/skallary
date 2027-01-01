// The note left in the data folder when the app's data has moved to another computer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dbFileHere, movedTo } from "../../src/data/moved.node.js";

const URL = "https://money.example.net";
let base: string;
beforeEach(() => { base = mkdtempSync(join(tmpdir(), "moved-")); });
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

function put(folder: string, file: string, text: string): void {
  mkdirSync(join(base, folder), { recursive: true });
  writeFileSync(join(base, folder, file), text);
}

function start(...args: string[]) {
  const env = { ...process.env, LOCALAPPDATA: base, FINANCE_NO_OPEN: "1", FINANCE_NO_AUTOSYNC: "1", NODE_ENV: "test" };
  for (const name of ["FINANCE_PORT", "SKALLARY_SAMPLE"]) delete (env as Record<string, string | undefined>)[name];
  return spawnSync(process.execPath, ["--import", "tsx", ...args], { cwd: resolve("."), env, encoding: "utf8", timeout: 25_000 });
}

describe("movedTo", () => {
  it("is null without a note", () => {
    expect(movedTo(base)).toBeNull();
    put("finance", "finance.db", "");
    expect(movedTo(base)).toBeNull();
  });

  it("gives the address from either data folder", () => {
    put("finance", "moved-to.txt", `${URL}/\r\n`);
    expect(movedTo(base)).toBe(URL);
    rmSync(join(base, "finance"), { recursive: true });
    put("skallary", "moved-to.txt", URL);
    expect(movedTo(base)).toBe(URL);
  });

  it.each(["darwin", "linux"] as const)("is found in the older place under the home folder on %s too", (platform) => {
    const env = { HOME: base };
    expect(movedTo(undefined, env, platform)).toBeNull();
    put("finance", "moved-to.txt", URL);
    expect(movedTo(undefined, env, platform)).toBe(URL);
    expect(() => dbFileHere(undefined, env, platform)).toThrow(URL);
    put("finance", "finance.db", "");
    expect(movedTo(undefined, env, platform)).toBeNull();
    expect(dbFileHere(undefined, env, platform)).toBe(join(base, "finance", "finance.db"));
  });

  it("does not count while a database is here, so putting the file back undoes the move", () => {
    put("finance", "moved-to.txt", URL);
    put("finance", "finance.db", "");
    expect(movedTo(base)).toBeNull();
  });

  it("refuses a note it cannot use, instead of starting over with an empty database", () => {
    for (const bad of ["", "money.example.net", "http://money.example.net", "https://a:b@money.example.net", `${URL}/page`, `${URL}?x=1`, `${URL}" & calc`]) {
      put("finance", "moved-to.txt", bad);
      expect(() => movedTo(base)).toThrow(/moved-to\.txt/);
    }
  });
});

describe("after the move, on the old computer", () => {
  beforeEach(() => put("finance", "moved-to.txt", URL));

  it("the server does not start and makes no database", () => {
    const r = start("server/index.ts");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`Your Skallary data has moved. Open ${URL} instead.`);
    expect(r.stderr).not.toContain("    at ");
    expect(existsSync(join(base, "skallary", "finance.db")) || existsSync(join(base, "finance", "finance.db"))).toBe(false);
  });

  it("a command that opens the file says where the data is and makes no database", () => {
    const r = start("cli/finance.ts", "actuals", "rollup");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(URL);
    expect(r.stderr).not.toContain("    at ");
    expect(existsSync(join(base, "skallary"))).toBe(false);
  });

  it("a command that asks the app asks it at the new address", () => {
    put("finance", "moved-to.txt", "https://127.0.0.1:9");
    const r = start("cli/finance.ts", "accounts");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("https://127.0.0.1:9");
  });

  it("a named port still means this computer", () => {
    const r = start("cli/finance.ts", "accounts", "--port", "9");
    expect(r.stderr).toContain("http://127.0.0.1:9");
  });
});
