// skl spending: prints the app's own figures from GET /api/spending. The route is stubbed with
// invented figures; tests/server/spending.test.ts covers how the server figures them.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runAppVerb } from "../../cli/app-verbs.js";
import type { SpendingReport } from "../../src/domain/spending-report.js";

const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const report = (): SpendingReport => ({
  year: "2026",
  today: "2026-12-02",
  budgetYear: { id: "plan-2026", name: "2026" },
  months,
  lastFullMonth: "2026-11",
  partMonth: { month: "2026-12", throughDay: 2 },
  lines: [
    { line: "Groceries", spentCents: 138000, budgetCents: 720000, differenceCents: 582000, lastYearCents: 50000 },
    { line: "Gifts", spentCents: 9000, budgetCents: null, differenceCents: null, lastYearCents: 0 },
    { line: "Dining", spentCents: 6000, budgetCents: 240000, differenceCents: 234000, lastYearCents: 9000 },
  ],
  totals: { spentCents: 153000, budgetCents: 960000, differenceCents: 807000, lastYearCents: 59000 },
});

let asked: string[];
let output: string[];
let answer: (path: string, query: URLSearchParams) => Response;
beforeEach(() => {
  asked = [];
  output = [];
  answer = (_path, query) => {
    const r = report();
    const line = query.get("line");
    if (line && line.toLowerCase() !== "groceries") return new Response(JSON.stringify({ ok: false, error: `No spending line named "${line}" in 2026. The closest: Groceries, Gifts, Dining.` }), { status: 404 });
    if (line) {
      r.detail = {
        line: "Groceries",
        months: months.map((month, i) => ({ month, spentCents: i === 0 ? 50000 : i === 11 ? 10000 : 0, budgetCents: 60000, differenceCents: 60000 - (i === 0 ? 50000 : i === 11 ? 10000 : 0), lastYearCents: i === 0 ? 45000 : i === 11 ? 5000 : 0, partial: i === 11 })),
        totals: r.lines[0],
      };
    }
    return new Response(JSON.stringify(r));
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    // Every app verb first asks whether the app is the sample; this one is not.
    if (u.pathname === "/api/instance") return new Response(JSON.stringify({ sample: false }));
    asked.push(`${init.method} ${u.pathname}${u.search}`);
    return answer(u.pathname.replace(/^\/api/, ""), u.searchParams);
  }));
});
afterEach(() => vi.unstubAllGlobals());
const run = (...args: string[]) => runAppVerb(args, { base: "http://127.0.0.1:4357", dryRun: false, out: (line) => output.push(line) }, "2026-12-02");

test("every line this year so far, most spent first, with totals", async () => {
  expect(await run("spending")).toBe(true);
  expect(asked).toEqual(["GET /api/spending"]);
  expect(output).toEqual([
    "Spending in 2026 so far: January through November, and December 1 to 2.",
    "Budget is for the same months (December's is the whole month's). Difference is budget minus spent; below zero is over budget.",
    "Last year is the same months of 2025, with December through the 2nd.",
    "",
    "Line                             Spent         Budget     Difference      Last year",
    "Groceries                    $1,380.00      $7,200.00      $5,820.00        $500.00",
    "Gifts                           $90.00      no budget                         $0.00",
    "Dining                          $60.00      $2,400.00      $2,340.00         $90.00",
    "Total                        $1,530.00      $9,600.00      $8,070.00        $590.00",
  ]);
});

test("one line, month by month, matched in any case", async () => {
  await run("spending", "groceries", "--year", "2026");
  expect(asked).toEqual(["GET /api/spending?year=2026&line=groceries"]);
  expect(output.slice(0, 5)).toEqual([
    "Groceries in 2026 so far: January through November, and December 1 to 2.",
    "Budget is for the same months (December's is the whole month's). Difference is budget minus spent; below zero is over budget.",
    "Last year is the same month of 2025, with December through the 2nd.",
    "",
    "Month                            Spent         Budget     Difference      Last year",
  ]);
  expect(output[5]).toBe("January                        $500.00        $600.00        $100.00        $450.00");
  expect(output[16]).toBe("December (so far)              $100.00        $600.00        $500.00         $50.00");
  expect(output[17]).toBe("Year to date                 $1,380.00      $7,200.00      $5,820.00        $500.00");
});

test("words after the command name one line, so quotes are optional", async () => {
  await run("spending", "Groceries");
  await expect(run("spending", "eating", "out")).rejects.toThrow('No spending line named "eating out"');
  expect(asked[1]).toBe("GET /api/spending?line=eating+out");
});

test("an unknown line passes the app's words on", async () => {
  await expect(run("spending", "Grocery")).rejects.toThrow('No spending line named "Grocery" in 2026. The closest: Groceries, Gifts, Dining.');
});

test("with no budget year, spending shows and the budget says so", async () => {
  answer = () => {
    const r = report();
    r.budgetYear = null;
    r.lines = r.lines.map((l) => ({ ...l, budgetCents: null, differenceCents: null }));
    r.totals = { ...r.totals, budgetCents: null, differenceCents: null };
    return new Response(JSON.stringify(r));
  };
  await run("spending");
  expect(output[1]).toBe("No budget year for 2026, so there is no budget to compare. To make one, open Budget and choose Set up budget.");
  expect(output).toContain("Groceries                    $1,380.00 no budget year                       $500.00");
  expect(output.at(-1)).toBe("Total                        $1,530.00 no budget year                       $590.00");
});

test("a finished year says so and has no month in progress", async () => {
  answer = () => {
    const r = report();
    r.year = "2025";
    r.months = months.map((m) => m.replace("2026", "2025"));
    r.lastFullMonth = "2025-12";
    r.partMonth = null;
    return new Response(JSON.stringify(r));
  };
  await run("spending", "--year", "2025");
  expect(output.slice(0, 3)).toEqual([
    "Spending in 2025: January through December.",
    "Budget is for the same months. Difference is budget minus spent; below zero is over budget.",
    "Last year is the same months of 2024.",
  ]);
});

test("a long line name widens its column, so the figures stay lined up", async () => {
  answer = () => {
    const r = report();
    r.lines[2] = { ...r.lines[2], line: "Entertainment & Recreation" };
    return new Response(JSON.stringify(r));
  };
  await run("spending");
  const table = output.slice(4);
  expect(table[3]).toBe("Entertainment & Recreation          $60.00      $2,400.00      $2,340.00         $90.00");
  expect(new Set(table.map((l) => l.length)).size).toBe(1);
});

test("--json prints the app's figures as they came", async () => {
  await run("spending", "--json");
  expect(JSON.parse(output.join("\n"))).toEqual(report());
});

test("--plan names the budget year to use when two start in the same year", async () => {
  await run("spending", "Groceries", "--year", "2026", "--plan", "Plan B");
  expect(asked).toEqual(["GET /api/spending?year=2026&line=Groceries&plan=Plan+B"]);
  await expect(run("spending", "--plan")).rejects.toThrow('Give the budget year\'s name after --plan, such as --plan "2026".');
});

test("a year that is not four digits is refused before asking the app", async () => {
  await expect(run("spending", "--year", "26")).rejects.toThrow("Give the year as four digits, such as 2026.");
  expect(asked).toEqual([]);
});
