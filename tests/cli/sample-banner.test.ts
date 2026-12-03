// When a command reads the sample, its answer starts with one plain line saying so. Real data
// gets nothing extra, and --json stays one valid JSON value.
import { afterEach, expect, test, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAppVerb, SAMPLE_BANNER } from "../../cli/app-verbs.js";
import { NodeRepository } from "../../src/data/repo.node.js";

afterEach(() => vi.unstubAllGlobals());

/** A stand-in app: /api/instance answers `sample`; the accounts routes answer one invented account. */
function stubApp(sample: boolean | "offline") {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    if (path === "/api/instance") {
      if (sample === "offline") throw new Error("no instance route");
      return new Response(JSON.stringify({ sample }));
    }
    if (path === "/api/accounts/manage") return new Response(JSON.stringify([{ id: "a1", name: "Invented Checking", includeInSpend: true, archived: false, balanceCents: 0 }]));
    if (path === "/api/account-balances") return new Response(JSON.stringify([{ accountId: "a1", balanceCents: 123400 }]));
    if (path === "/api/wishlist") return new Response(JSON.stringify([{ id: "w1", name: "Invented bike", costCents: 50000, priority: 1 }]));
    return new Response("{}", { status: 404 });
  }));
}
const app = async (...args: string[]) => {
  const lines: string[] = [];
  await runAppVerb(args, { base: "http://127.0.0.1:4357", dryRun: false, out: (l) => lines.push(l) });
  return lines;
};

test("a running-app command that reads the sample says so first, once", async () => {
  stubApp(true);
  const lines = await app("accounts");
  expect(lines[0]).toBe("Sample data (invented), not your own.");
  expect(lines.filter((l) => l === SAMPLE_BANNER)).toHaveLength(1);
  expect(lines[1]).toContain("Invented Checking");
  expect(lines[1]).toContain("$1,234.00");
});

test("real data gets nothing extra, and an app that does not answer counts as real", async () => {
  for (const real of [false, "offline"] as const) {
    stubApp(real);
    const lines = await app("accounts");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("Invented Checking");
  }
});

test("--json from the sample stays valid JSON, with the answer under result", async () => {
  const spendingApp = (sample: boolean) => vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    new Response(JSON.stringify(new URL(url).pathname === "/api/instance" ? { sample } : { year: "2026", lines: [] }))));
  spendingApp(true);
  expect(JSON.parse((await app("spending", "--json")).join("\n"))).toEqual({ sampleData: SAMPLE_BANNER, result: { year: "2026", lines: [] } });
  spendingApp(false);
  expect(JSON.parse((await app("spending", "--json")).join("\n"))).toEqual({ year: "2026", lines: [] });
});

/** A database file with one invented budget year, stamped as the sample's or not. */
function dbFile(stamped: boolean): string {
  const file = join(mkdtempSync(join(tmpdir(), "skl-banner-")), "t.db");
  const repo = new NodeRepository(file);
  if (stamped) repo.setSetting("sample_data", "true");
  repo.createPlan({ id: "invented", name: "Sample year", startDate: "2026-01-01", endDate: "2026-12-31" });
  repo.connection().close();
  return file;
}
const file = (db: string, ...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", ...args, "--db", db], { encoding: "utf8", env: { ...process.env, SKALLARY_SAMPLE: "" } });

test("a (file) command on a sample database says so first; on a real one, nothing extra", () => {
  const sample = file(dbFile(true), "plan", "list");
  expect(sample.status).toBe(0);
  expect(sample.stdout.trimEnd().split(/\r?\n/)).toEqual([SAMPLE_BANNER, "invented  Sample year              2026-01-01 .. 2026-12-31"]);
  const real = file(dbFile(false), "plan", "list");
  expect(real.stdout.trimEnd().split(/\r?\n/)).toEqual(["invented  Sample year              2026-01-01 .. 2026-12-31"]);
  const realJson = file(dbFile(false), "plan", "list", "--json");
  expect(JSON.parse(realJson.stdout)).toMatchObject([{ id: "invented" }]);
  const sampleJson = file(dbFile(true), "plan", "list", "--json");
  expect(JSON.parse(sampleJson.stdout)).toMatchObject({ sampleData: SAMPLE_BANNER, result: [{ id: "invented" }] });
});
