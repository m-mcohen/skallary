import { afterEach, expect, test, vi } from "vitest";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import { sampleMode, assertSampleServer, assertSampleDb } from "../../cli/sample-mode.js";
import { runAppVerb } from "../../cli/app-verbs.js";
import { NodeRepository } from "../../src/data/repo.node.js";

afterEach(() => vi.unstubAllGlobals());
test("sample mode pins port and folder", () => {
  expect(sampleMode({ SKALLARY_SAMPLE: "1", LOCALAPPDATA: "C:/invented" })).toEqual({ port: "4330", base: join("C:/invented", "skallary-sample") });
  const root = mkdtempSync(join(tmpdir(), "skl-folder-"));
  const folder = join(root, "skallary-sample", "skallary");
  mkdirSync(folder, { recursive: true });
  const repo = new NodeRepository(join(folder, "finance.db"));
  repo.setSetting("sample_data", "true");
  repo.createPlan({ id: "invented", name: "Sample year", startDate: "2026-01-01", endDate: "2026-12-31" });
  repo.connection().close();
  const result = spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "plan", "list", "--json"], { encoding: "utf8", env: { ...process.env, LOCALAPPDATA: root, SKALLARY_SAMPLE: "1" } });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject([{ id: "invented", name: "Sample year" }]);
});
test("not running gives the start message and never tries 4321", async () => {
  const fetcher = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", fetcher);
  await expect(runAppVerb(["accounts"], { base: "http://127.0.0.1:4330", sample: true, dryRun: false, out: () => {} })).rejects.toThrow("The sample app is not running. Start it with Start-Sample.cmd, then try again.");
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["http://127.0.0.1:4330/api/instance"]);
});
test("non-sample server refused", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ sample: false }))));
  await expect(assertSampleServer("http://127.0.0.1:4357")).rejects.toThrow("That is not the sample app, so nothing was done.");
});
test("non-sample database refused", () => {
  const file = join(mkdtempSync(join(tmpdir(), "skl-stamp-")), "test.db");
  const db = new Database(file);
  db.exec("CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT)");
  db.close();
  expect(() => assertSampleDb(file)).toThrow("That database is not sample data, so nothing was done.");
  const stamped = new Database(file);
  stamped.prepare("INSERT INTO app_settings VALUES (?, ?)").run("sample_data", "true");
  stamped.close();
  expect(() => assertSampleDb(file)).not.toThrow();
});
test("--port and --db refused in sample mode", () => {
  for (const flag of ["--port", "--db"]) {
    const result = spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "accounts", flag, "invented"], { encoding: "utf8", env: { ...process.env, LOCALAPPDATA: mkdtempSync(join(tmpdir(), "skl-options-")), SKALLARY_SAMPLE: "1" } });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("In the sample commands window, commands only reach the sample.");
  }
});
test("without SKALLARY_SAMPLE nothing changes", async () => {
  expect(sampleMode({ LOCALAPPDATA: "C:/invented" })).toBeNull();
  const fetcher = vi.fn().mockImplementation(async () => new Response("[]"));
  vi.stubGlobal("fetch", fetcher);
  await runAppVerb(["accounts"], { base: "http://127.0.0.1:4357", dryRun: false, out: () => {} });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["http://127.0.0.1:4357/api/accounts/manage", "http://127.0.0.1:4357/api/account-balances"]);
});
test("sample mode without LOCALAPPDATA gives a plain message, not a stack trace", () => {
  const env: NodeJS.ProcessEnv = { ...process.env, SKALLARY_SAMPLE: "1" };
  delete env.LOCALAPPDATA;
  const result = spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "accounts"], { encoding: "utf8", env });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe("LOCALAPPDATA is not set, so the sample folder cannot be found.");
});
