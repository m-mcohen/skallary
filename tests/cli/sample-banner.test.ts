// When a command reads the sample, its answer starts with one plain line saying so. Real data
// gets nothing extra, and --json stays one valid JSON value.
import { afterEach, expect, test, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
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

test("real data gets nothing extra", async () => {
  stubApp(false);
  const lines = await app("accounts");
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain("Invented Checking");
});

test("when the app does not say whether it is the sample, the command is refused before it reads anything", async () => {
  const refusal = "The app at http://127.0.0.1:4357 did not say whether it holds the sample or your own data, so nothing was read or changed. Check that the app is open at that address, then try again.";
  const cases: [string, (url: string) => Promise<Response>][] = [
    ["a network error", async () => { throw new Error("offline"); }],
    ["a 503", async () => new Response("unavailable", { status: 503 })],
    ["a body that is not JSON", async () => new Response("<html>")],
    ["a body without the answer", async () => new Response(JSON.stringify({}))],
  ];
  for (const [label, instance] of cases) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      asked.push(path);
      // Every other route would answer, as in the case where only /api/instance fails.
      return path === "/api/instance" ? instance(url) : new Response(JSON.stringify({ year: "2026", lines: [] }));
    }));
    const lines: string[] = [];
    await expect(runAppVerb(["spending", "--json"], { base: "http://127.0.0.1:4357", dryRun: false, out: (l) => lines.push(l) }), label).rejects.toThrow(refusal);
    expect(asked, label).toEqual(["/api/instance"]);
    expect(lines, label).toEqual([]);
  }
});

test("when nothing is listening, the refusal says the app is not open and how to open it", async () => {
  const opening = process.platform === "win32" ? "Open it again from the Start menu." : "Open it again with start.sh.";
  // A stand-in for the error fetch gives when the connection is refused.
  vi.stubGlobal("fetch", vi.fn(async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); }));
  await expect(app("spending")).rejects.toThrow(`Skallary is not open at http://127.0.0.1:4357, so nothing was read or changed. ${opening} Then try again.`);
  vi.unstubAllGlobals();
  // The real thing: a port that was just freed, so nothing answers there.
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((done) => server.close(() => done()));
  const lines: string[] = [];
  await expect(runAppVerb(["spending"], { base: `http://127.0.0.1:${port}`, dryRun: false, out: (l) => lines.push(l) })).rejects.toThrow(`Skallary is not open at http://127.0.0.1:${port}, so nothing was read or changed.`);
  expect(lines).toEqual([]);
});

test("--json from the sample stays valid JSON, with the answer under result", async () => {
  const spendingApp = (sample: boolean) => vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    new Response(JSON.stringify(new URL(url).pathname === "/api/instance" ? { sample } : { year: "2026", lines: [] }))));
  spendingApp(true);
  expect(JSON.parse((await app("spending", "--json")).join("\n"))).toEqual({ sampleData: SAMPLE_BANNER, result: { year: "2026", lines: [] } });
  spendingApp(false);
  expect(JSON.parse((await app("spending", "--json")).join("\n"))).toEqual({ year: "2026", lines: [] });
});

test("skl merchants and skl transactions say they read the sample first, and --json carries the mark", async () => {
  const merchants = { from: "2026-03-01", to: "2026-03-31", today: "2026-12-07", line: null, merchants: [], refundsCents: null, purchasesCents: 0, totalCents: 0, detail: null };
  const list = { from: "2026-03-01", to: "2026-03-31", today: "2026-12-07", line: null, merchant: null, rows: [], count: 0, totalCents: 0, limit: 100, leftOut: 0 };
  const merchantsApp = (sample: boolean) => vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    return new Response(JSON.stringify(path === "/api/instance" ? { sample } : path === "/api/merchant-spending" ? merchants : list));
  }));
  merchantsApp(true);
  expect((await app("merchants", "--month", "2026-03"))[0]).toBe(SAMPLE_BANNER);
  expect((await app("transactions", "--month", "2026-03"))[0]).toBe(SAMPLE_BANNER);
  expect(JSON.parse((await app("merchants", "--json")).join("\n"))).toEqual({ sampleData: SAMPLE_BANNER, result: merchants });
  expect(JSON.parse((await app("transactions", "--json")).join("\n"))).toEqual({ sampleData: SAMPLE_BANNER, result: list });
  merchantsApp(false);
  expect(await app("merchants", "--month", "2026-03")).toEqual(["No spending in March 2026."]);
  expect(JSON.parse((await app("transactions", "--json")).join("\n"))).toEqual(list);
});

test("skl review says it reads the sample first, and --json carries the mark, for the list and for filing", async () => {
  const list = { batch: "0a1b2c3d4e", rows: [{ number: 1, sourceTransactionId: "s1", date: "2026-03-04", merchant: "Invented Cafe", amountCents: -1200, account: "Invented Card", likelyCategory: null }] };
  const filed = { dryRun: false, category: "Dining", rows: [{ ...list.rows[0], filingId: 7 }], rules: [] };
  const reviewApp = (sample: boolean) => vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    return new Response(JSON.stringify(path === "/api/instance" ? { sample } : path === "/api/review" ? list : filed));
  }));
  reviewApp(true);
  const lines = await app("review");
  expect(lines[0]).toBe(SAMPLE_BANNER);
  expect(lines.filter((l) => l === SAMPLE_BANNER)).toHaveLength(1);
  expect(JSON.parse((await app("review", "--json")).join("\n"))).toEqual({ sampleData: SAMPLE_BANNER, result: list });
  expect(JSON.parse((await app("review", "file", "1", "Dining", "--batch", list.batch, "--json")).join("\n"))).toEqual({ sampleData: SAMPLE_BANNER, result: filed });
  reviewApp(false);
  expect(JSON.parse((await app("review", "--json")).join("\n"))).toEqual(list);
});

test("skl forecast and skl runway refuse --db or a budget id before sending anything, the sample question included", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ sample: false })));
  vi.stubGlobal("fetch", fetcher);
  await expect(app("forecast", "--db", "invented.db")).rejects.toThrow("not a database file");
  await expect(app("runway", "plan-2026")).rejects.toThrow("takes no budget id");
  expect(fetcher).not.toHaveBeenCalled();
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

test("in the sample window, a refusal because the server is not the sample, or not running, starts with the sample line once", async () => {
  const refusalFor = async (instance: (() => Response) | "offline", argv: string[]) => {
    vi.stubGlobal("fetch", vi.fn(async () => { if (instance === "offline") throw new Error("offline"); return instance(); }));
    const lines: string[] = [];
    const error = await runAppVerb(argv, { base: "http://127.0.0.1:4357", dryRun: false, sample: true, out: (l) => lines.push(l) }).then(() => null, (e: Error) => e);
    return { lines, message: error?.message };
  };
  const notSample = await refusalFor(() => new Response(JSON.stringify({ sample: false })), ["spending"]);
  expect(notSample.message).toBe("That is not the sample app, so nothing was done.");
  expect(notSample.lines).toEqual([SAMPLE_BANNER]);
  const notRunning = await refusalFor("offline", ["spending"]);
  expect(notRunning.message).toContain("The sample app is not running.");
  expect(notRunning.lines).toEqual([SAMPLE_BANNER]);
  // --json stays one JSON value: nothing is printed ahead of the refusal.
  expect((await refusalFor("offline", ["spending", "--json"])).lines).toEqual([]);
});
