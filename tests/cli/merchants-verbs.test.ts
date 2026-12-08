// skl merchants and skl transactions: the real CLI in a child process, against a real server on the
// invented household of tests/server/merchants-fixture.ts (with --port). The text must carry the
// routes' own figures; the screens' agreement with the routes is proven in
// tests/server/merchants-screen-match.test.tsx.
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { execFile } from "node:child_process";
import { startMerchantsFixture, type MerchantsFixture } from "../server/merchants-fixture";
import { formatCents } from "../../src/domain/money";
import { runAppVerb } from "../../cli/app-verbs.js";

let fx: MerchantsFixture;
let port: string;
beforeAll(async () => {
  fx = await startMerchantsFixture("skl-merchants-cli-");
  port = new URL(fx.origin).port;
});
afterAll(() => fx.close());
afterEach(() => vi.unstubAllGlobals());

/** Runs the CLI without blocking this worker's event loop, where the server lives. */
const run = (...args: string[]) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
    const env = { ...process.env, SKALLARY_SAMPLE: "" };
    execFile(process.execPath, ["--import", "tsx", "cli/finance.ts", ...args, "--port", port], { encoding: "utf8", env }, (err, stdout, stderr) => {
      done({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
const route = async (path: string) => (await fetch(fx.origin + "/api" + path)).json() as Promise<any>;

describe("skl merchants and skl transactions", () => {
  test("merchants prints the route's merchants, refunds and total", async () => {
    const r = await route("/merchant-spending?month=2026-03");
    const { code, stdout, stderr } = await run("merchants", "--month", "2026-03");
    expect([code, stderr]).toEqual([0, ""]);
    const lines = stdout.trimEnd().split(/\r?\n/);
    expect(lines[0]).toBe("Spending by merchant, March 2026.");
    for (const m of r.merchants) expect(lines.some((l) => l.startsWith(m.merchant) && l.includes(formatCents(m.spentCents)) && l.includes(m.share))).toBe(true);
    expect(lines.some((l) => l.startsWith("Refunds and credits") && l.includes(formatCents(r.refundsCents)))).toBe(true);
    expect(lines.at(-1)).toMatch(new RegExp(`^Total\\s+${formatCents(r.totalCents).replace(/[.$]/g, "\\$&")}$`));
  });
  test("one merchant prints each month, and a name in any case works", async () => {
    const { stdout } = await run("merchants", "corner grocer", "--from", "2026-01-01", "--to", "2026-03-31");
    const lines = stdout.trimEnd().split(/\r?\n/);
    expect(lines[0]).toBe("Spending at Corner Grocer, 2026-01-01 to 2026-03-31.");
    expect(lines.at(-1)).toMatch(/^\d+ charges\. Purchases .+, refunds .+\.$/);
  });
  test("one merchant's months and total are the route's, with refunds shown as a positive amount", async () => {
    const r = await route("/merchant-spending?from=2026-01-01&to=2026-03-31&merchant=Corner%20Grocer");
    const { stdout } = await run("merchants", "Corner Grocer", "--from", "2026-01-01", "--to", "2026-03-31");
    const lines = stdout.trimEnd().split(/\r?\n/);
    expect(lines[1]).toBe("");
    expect(lines[2].startsWith("Month")).toBe(true);
    expect(lines.some((l) => l.startsWith("March") && l.includes(formatCents(r.detail.months.find((m: any) => m.month === "2026-03").spentCents)))).toBe(true);
    expect(lines.some((l) => l.startsWith("Total") && l.endsWith(formatCents(r.detail.spentCents)))).toBe(true);
    expect(lines.at(-1)).toBe(`${r.detail.charges} charges. Purchases ${formatCents(r.detail.purchasesCents)}, refunds ${formatCents(r.detail.refundsCents)}.`);
    expect(r.detail.refundsCents).toBeGreaterThan(0);
  });
  test("transactions prints full dates, the cut line, the total over every match and the left-out line", async () => {
    const r = await route("/transaction-list?month=2026-03&limit=2");
    const { stdout } = await run("transactions", "--month", "2026-03", "--limit", "2");
    const lines = stdout.trimEnd().split(/\r?\n/);
    expect(lines[0]).toBe("Transactions that count as spending, March 2026.");
    expect(lines.filter((l) => /^2026-03-\d\d /.test(l)).length).toBe(2);
    expect(lines).toContain(`Showing the newest 2 of ${r.count}. Add --limit ${r.count} to see them all.`);
    expect(lines).toContain(`${r.count} transactions, total ${formatCents(r.totalCents)}.`);
    expect(lines.at(-1)).toBe(`${r.leftOut} other rows in this period are not spending (transfers, income, or accounts that are not counted). The Transactions screen shows them.`);
  });
  test("one transaction and one left-out row use the singular words", async () => {
    const [one, left] = await Promise.all([
      run("transactions", "--merchant", "Food Bank", "--month", "2026-03"),
      // 2026-03-07 holds one Corner Grocer charge, on the old card that is not counted: no spending, one row left out.
      run("transactions", "--merchant", "Corner Grocer", "--from", "2026-03-07", "--to", "2026-03-07"),
    ]);
    const lines = one.stdout.trimEnd().split(/\r?\n/);
    expect(lines.some((l) => /^1 transaction, total \$\d/.test(l))).toBe(true);
    expect(lines.some((l) => l.startsWith("Showing the newest"))).toBe(false);
    expect(left.stdout.trimEnd().split(/\r?\n/)).toEqual([
      "Transactions that count as spending, 2026-03-07 to 2026-03-07. Merchant: Corner Grocer.",
      "",
      "No spending in 2026-03-07 to 2026-03-07.",
      "1 other row in this period is not spending (a transfer, income, or an account that is not counted). The Transactions screen shows it.",
    ]);
  });
  test("the heading names the merchant and the budget line", async () => {
    const { stdout } = await run("transactions", "--merchant", "grocer", "--line", "groceries", "--month", "2026-03");
    expect(stdout.split(/\r?\n/)[0]).toBe("Transactions that count as spending, March 2026. Merchant: Corner Grocer. Budget line: Groceries.");
  });
  test("an empty period says so and exits 0", async () => {
    const [a, b] = await Promise.all([run("merchants", "--month", "2025-01"), run("transactions", "--month", "2025-01")]);
    expect([a.code, a.stdout.trim()]).toEqual([0, "No spending in January 2025."]);
    expect([b.code, b.stdout.trim().split(/\r?\n/)]).toEqual([0, ["Transactions that count as spending, January 2025.", "", "No spending in January 2025."]]);
  });
  test("refusals from the app are passed on in its words", async () => {
    const [bad, none, two] = await Promise.all([run("transactions", "--month", "2026-13"), run("merchants", "zzz"), run("transactions", "--month", "2026-03", "--year", "2026")]);
    expect(two.stderr.trim()).toBe("Choose one of --month, --year, or --from with --to.");
    expect([bad.code, bad.stderr.trim()]).toEqual([1, "Give the month as YYYY-MM, such as 2026-03."]);
    expect(none.code).toBe(1);
    expect(none.stderr).toContain('No merchant named "zzz". The closest: ');
  });
  test("a flag with no value is refused before anything is sent, in plain words", async () => {
    // These never reach the app beyond its sample question, so they run in this process.
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ sample: false })));
    vi.stubGlobal("fetch", fetcher);
    const refusal = async (...args: string[]) => {
      const err = await runAppVerb(args, { base: "http://127.0.0.1:4357", dryRun: false, out: () => {} }).then(() => null, (e: Error) => e);
      return err?.message;
    };
    expect(await refusal("transactions", "--merchant")).toBe('Give the name after --merchant, such as --merchant "Corner Grocer".');
    expect(await refusal("merchants", "--line")).toBe('Give the budget line after --line, such as --line "Groceries".');
    expect(await refusal("merchants", "--month")).toBe("Give the month as YYYY-MM, such as 2026-03.");
    expect(await refusal("merchants", "--year", "--line", "Groceries")).toBe("Give the year as four digits, such as 2026.");
    expect(await refusal("transactions", "--limit")).toBe("Give --limit as a whole number from 1 to 10000, such as 200.");
    expect(await refusal("transactions", "grocer")).toContain('skl transactions takes no name. Drop "grocer".');
    expect(fetcher.mock.calls.every(([url]) => String(url).endsWith("/api/instance"))).toBe(true);
  });
  test("--json prints the route's answer", async () => {
    const [{ stdout }, t] = await Promise.all([run("merchants", "--month", "2026-03", "--json"), run("transactions", "--month", "2026-03", "--limit", "3", "--json")]);
    expect(JSON.parse(stdout)).toEqual(await route("/merchant-spending?month=2026-03"));
    expect(JSON.parse(t.stdout)).toEqual(await route("/transaction-list?month=2026-03&limit=3"));
  });
  test("a long merchant name widens the column and is never cut", async () => {
    const { stdout } = await run("merchants", "--month", "2026-03");
    const lines = stdout.trimEnd().split(/\r?\n/);
    const long = "The Extraordinarily Long Named Hardware And Garden Supply Company";
    const longRow = lines.find((l) => l.startsWith(long + "  "))!;
    expect(longRow).toBeDefined();
    // The Spent figures end in the same column on every merchant row and in the heading.
    const spentEnd = (l: string) => l.search(/\d\.\d\d/) + 4;
    const heading = lines.find((l) => l.startsWith("Merchant"))!;
    const cornerRow = lines.find((l) => l.startsWith("Corner Grocer"))!;
    expect(spentEnd(longRow)).toBe(spentEnd(cornerRow));
    expect(heading.indexOf("Spent") + "Spent".length).toBe(spentEnd(longRow));
  });
});
