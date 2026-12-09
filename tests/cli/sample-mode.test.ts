import { afterEach, expect, test, vi } from "vitest";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import Database from "better-sqlite3";
import { sampleMode, assertSampleServer, assertSampleDb } from "../../cli/sample-mode.js";
import { runAppVerb } from "../../cli/app-verbs.js";
import { sampleStartFile } from "../../server/platform.js";
import { NodeRepository } from "../../src/data/repo.node.js";

afterEach(() => vi.unstubAllGlobals());
test("sample mode follows the folder the launcher names, and only the two sample folders", () => {
  const local = "C:/invented";
  const walk = join(local, "skallary-walkthrough");
  expect(sampleMode({ SKALLARY_SAMPLE: "1", LOCALAPPDATA: local, SKALLARY_SAMPLE_BASE: walk })).toEqual({ port: "4330", base: walk });
  expect(sampleMode({ SKALLARY_SAMPLE: "1", LOCALAPPDATA: local, SKALLARY_SAMPLE_BASE: join(local, "skallary-sample") })).toEqual({ port: "4330", base: join(local, "skallary-sample") });
  // Anything else falls back to the filled sample's folder, never the real app's.
  for (const other of [join(local, "skallary"), join(local, "finance"), "C:/elsewhere"]) {
    expect(sampleMode({ SKALLARY_SAMPLE: "1", LOCALAPPDATA: local, SKALLARY_SAMPLE_BASE: other })).toEqual({ port: "4330", base: join(local, "skallary-sample") });
  }
});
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
  // The sample's answers say so, and --json stays one valid JSON value.
  expect(JSON.parse(result.stdout)).toMatchObject({ sampleData: "Sample data (invented), not your own.", result: [{ id: "invented", name: "Sample year" }] });
});
test("not running gives the start message and never tries 4321", async () => {
  const fetcher = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", fetcher);
  await expect(runAppVerb(["accounts"], { base: "http://127.0.0.1:4330", sample: true, dryRun: false, out: () => {} })).rejects.toThrow(`The sample app is not running. Start it with ${sampleStartFile()}, then try again.`);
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
test("skl review and skl review file refuse --port and --db in sample mode, before asking the app anything", () => {
  for (const words of [["review"], ["review", "file", "1", "Invented line", "--batch", "0a1b2c3d4e"]]) {
    for (const flag of ["--port", "--db"]) {
      const result = spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", ...words, flag, "invented"], { encoding: "utf8", env: { ...process.env, LOCALAPPDATA: mkdtempSync(join(tmpdir(), "skl-options-")), SKALLARY_SAMPLE: "1" } });
      expect(result.status, words.concat(flag).join(" ")).toBe(1);
      expect(result.stderr.trim()).toBe("In the sample commands window, commands only reach the sample.");
      expect(result.stdout).toBe("");
    }
  }
});
test("without SKALLARY_SAMPLE nothing changes", async () => {
  expect(sampleMode({ LOCALAPPDATA: "C:/invented" })).toBeNull();
  const fetcher = vi.fn().mockImplementation(async (url: string) => new Response(url.endsWith("/api/instance") ? JSON.stringify({ sample: false }) : "[]"));
  vi.stubGlobal("fetch", fetcher);
  await runAppVerb(["accounts"], { base: "http://127.0.0.1:4357", dryRun: false, out: () => {} });
  // Only the question whether the app is the sample is added; it answers no here.
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["http://127.0.0.1:4357/api/instance", "http://127.0.0.1:4357/api/accounts/manage", "http://127.0.0.1:4357/api/account-balances"]);
});
test("sample mode without LOCALAPPDATA gives a plain message, not a stack trace", () => {
  const env: NodeJS.ProcessEnv = { ...process.env, SKALLARY_SAMPLE: "1" };
  delete env.LOCALAPPDATA;
  const result = spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "accounts"], { encoding: "utf8", env });
  expect(result.status).toBe(1);
  // Only Windows needs LOCALAPPDATA; a Mac or Linux finds the sample folder from HOME, and the sample is not running here.
  expect(result.stderr.trim()).toBe(process.platform === "win32" ? "LOCALAPPDATA is not set, so the sample folder cannot be found."
    : "The sample app is not running. Start it with start-sample.sh, then try again.");
});
// The sample's port (4330) is fixed in the CLI and cannot be pointed elsewhere, so "the sample is
// not running" can only be checked when nothing listens there. With the sample open, that one
// check is skipped (never asking the real sample anything); the --port refusal still runs.
const portBusy = (port: number) => new Promise<boolean>((done) => {
  const socket = createConnection({ port, host: "127.0.0.1" });
  socket.once("connect", () => { socket.destroy(); done(true); });
  socket.once("error", () => done(false));
});
const sampleOpen = await portBusy(4330);

test("in sample mode, FINANCE_PORT and --port never reach another app", async () => {
  // A stand-in for the real app on its own port; it must never be asked anything.
  const { createServer } = await import("node:http");
  let asked = 0;
  const other = createServer((_q, r) => { asked++; r.setHeader("content-type", "application/json"); r.end("[]"); });
  await new Promise<void>((ok) => other.listen(0, "127.0.0.1", () => ok()));
  const port = String((other.address() as { port: number }).port);
  const env = { ...process.env, LOCALAPPDATA: mkdtempSync(join(tmpdir(), "skl-port-")), SKALLARY_SAMPLE: "1", FINANCE_PORT: port };
  const run = (...args: string[]) => new Promise<{ status: number | null; stderr: string }>((ok) => {
    const child = spawn(process.execPath, ["--import", "tsx", "cli/finance.ts", ...args], { env });
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (status) => ok({ status, stderr }));
  });
  try {
    if (!sampleOpen) {
      const plain = await run("accounts");
      expect(plain.status).toBe(1);
      // The sample port is not answering in the test, so the start message; never the other app.
      expect(plain.stderr).toContain(`The sample app is not running. Start it with ${sampleStartFile()}, then try again.`);
    }
    const flagged = await run("accounts", "--port", port);
    expect(flagged.status).toBe(1);
    expect(flagged.stderr).toContain("In the sample commands window, commands only reach the sample.");
    expect(asked).toBe(0);
  } finally {
    other.close();
  }
}, 30_000);

test("on a Mac and on Linux the sample folders sit in the system's data place, with no LOCALAPPDATA", () => {
  const home = resolve("made-up", "home", "sam");
  expect(sampleMode({ SKALLARY_SAMPLE: "1", HOME: home }, "darwin")).toEqual({ port: "4330", base: join(home, "Library", "Application Support", "skallary-sample") });
  expect(sampleMode({ SKALLARY_SAMPLE: "1", HOME: home }, "linux")).toEqual({ port: "4330", base: join(home, ".local", "share", "skallary-sample") });
  for (const platform of ["darwin", "linux"] as const) {
    const base = platform === "darwin" ? join(home, "Library", "Application Support") : join(home, ".local", "share");
    const walk = join(base, "skallary-walkthrough");
    expect(sampleMode({ SKALLARY_SAMPLE: "1", HOME: home, SKALLARY_SAMPLE_BASE: walk }, platform)?.base).toBe(walk);
  }
});
