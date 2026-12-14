// tests/cli/hsa-verbs.test.ts -- skl hsa, against a stubbed app. Values invented.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { APP_USAGE, renderHouseholdUsage, runAppVerb } from "../../cli/app-verbs.js";

let writes: { method: string; path: string; body: any }[];
let output: string[];
let hsa: any;
let ledger: any;
let refuseWith: string | null;
const ACCOUNTS = [
  { id: "chk", name: "Pinecrest Joint Checking ...0101", archived: false },
  { id: "hsa-1", name: "Lakeshore Health Savings ...0505", archived: false },
  { id: "hsa-0", name: "Harborview Health Savings ...0909", archived: false },
];

beforeEach(() => {
  writes = []; output = []; refuseWith = null;
  hsa = { pot: null, accountId: null, accountProblem: null, earlierAccountIds: [], limits: [] };
  ledger = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/api/, "");
    if (path === "/instance") return new Response(JSON.stringify({ sample: false }));
    if (init.method === "GET") {
      const result = ({
        "/pots/hsa": hsa, "/pots/hsa/ledger": ledger, "/accounts/manage": ACCOUNTS,
        "/settings/charity-pot": { on: true, name: "Charity", kind: "percent" },
      } as Record<string, unknown>)[path];
      if (result === undefined) throw new Error(`Unexpected GET ${path}`);
      return new Response(JSON.stringify(result));
    }
    writes.push({ method: init.method!, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (refuseWith) return new Response(JSON.stringify({ error: refuseWith }), { status: 400 });
    if (init.method === "DELETE" && path.startsWith("/pots/hsa/marks/")) return new Response(null, { status: 204 });
    if (path.startsWith("/pots/hsa/marks/")) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(hsa));
  }));
});
afterEach(() => vi.unstubAllGlobals());
const run = (...args: string[]) => runAppVerb(args, { base: "http://127.0.0.1:4357", dryRun: args.includes("--dry-run"), out: (line) => output.push(line) }, "2026-11-20");
const text = () => output.join("\n");

test("show with no HSA says it is off", async () => {
  expect(await run("hsa", "show")).toBe(true);
  expect(text()).toContain("The HSA is off.");
});

test("show prints the settings, an earlier account and the ledger in the screen's words", async () => {
  hsa = { pot: { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"] }, accountId: "hsa-1", accountProblem: null, earlierAccountIds: ["hsa-0"], limits: [{ year: 2026, limitCents: 400000, confirmed: true }] };
  ledger = {
    year: 2026, depositsCents: 45000, limitCents: 400000, limitConfirmed: true, limitCarriedFrom: null, roomCents: 355000, overCents: 0,
    since: "2026-01-01", medicalCents: 6000, paidBackCents: 1500, paidStraightCents: 2500, notYetPaidBackCents: 4500,
    account: { id: "hsa-1", name: "Lakeshore Health Savings ...0505" }, balanceCents: 123400, balanceDate: "2026-06-29",
  };
  await run("hsa", "show");
  const t = text();
  expect(t).toContain("Lakeshore Health Savings");
  expect(t).toContain("Earlier HSA accounts still counted: Harborview Health Savings");
  expect(t).toMatch(/In the HSA now\s+\$1,234\.00 as of/);
  expect(t).toMatch(/Room left\s+\$3,550\.00/);
  expect(t).toMatch(/Not yet paid back\s+\$45\.00/);
  expect(writes).toEqual([]);
});

test("on with --dry-run sends nothing and names the account", async () => {
  await run("hsa", "on", "--account", "Lakeshore Health Savings", "--dry-run");
  expect(writes).toEqual([]);
  expect(text()).toContain("Lakeshore Health Savings");
  expect(text()).toContain("nothing was changed");
});

test("on makes one save with the account in it, and says which figures move", async () => {
  await run("hsa", "on", "--account", "Lakeshore Health Savings");
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ method: "PUT", path: "/pots/hsa", body: { on: true, accountId: "hsa-1", startMonth: "2026-11", categories: ["Medical", "Dental"], name: "HSA" } });
  expect(writes.some((w) => w.path === "/pots/hsa/account")).toBe(false);
  expect(text()).toContain("income totals");
  expect(text()).toContain("What Charity owes is a share of your income");
  expect(text()).toContain("Your paycheck benefit and your salary figures do not change.");
});

test("on with another account in use names the earlier one", async () => {
  hsa = { pot: { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical"] }, accountId: "hsa-0", accountProblem: null, earlierAccountIds: [], limits: [] };
  await run("hsa", "on", "--account", "Lakeshore");
  expect(writes[0].body).toMatchObject({ startMonth: "2026-01", categories: ["Medical"], accountId: "hsa-1" });
  expect(text()).toContain("Harborview Health Savings ...0909 still counts as an earlier HSA account.");
});

test("limit 4000 saves this year's limit in cents", async () => {
  await run("hsa", "limit", "4000");
  expect(writes).toEqual([{ method: "PUT", path: "/pots/hsa/limits/2026", body: { limitCents: 400000 } }]);
});

test("limit abc is refused in plain words and sends nothing", async () => {
  await expect(run("hsa", "limit", "abc")).rejects.toThrow('"abc" is not an amount in dollars');
  expect(writes).toEqual([]);
});

test("a refusal from the app is printed in its own words", async () => {
  refuseWith = "This account is the charity pot's account. An account can be one or the other.";
  await expect(run("hsa", "on", "--account", "Pinecrest")).rejects.toThrow("This account is the charity pot's account. An account can be one or the other.");
});

test("off keeps the limits and marks", async () => {
  hsa = { pot: { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical"] }, accountId: "hsa-1", accountProblem: null, earlierAccountIds: [], limits: [] };
  await run("hsa", "off");
  expect(writes).toEqual([{ method: "PUT", path: "/pots/hsa", body: { on: false, name: "HSA", startMonth: "2026-01", categories: ["Medical"] } }]);
  expect(text()).toContain("The HSA is off. Its limits and marks are kept.");
});

test("categories replace the list; mark --not and --clear set and remove the mark", async () => {
  hsa = { pot: { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical"] }, accountId: "hsa-1", accountProblem: null, earlierAccountIds: [], limits: [] };
  await run("hsa", "categories", "Medical", "Dental", "Vision");
  expect(writes[0]).toMatchObject({ method: "PUT", path: "/pots/hsa", body: { categories: ["Medical", "Dental", "Vision"] } });
  expect(writes[0].body).not.toHaveProperty("accountId");
  await run("hsa", "mark", "txn-7", "--not");
  await run("hsa", "mark", "txn-7", "--clear");
  expect(writes.slice(1)).toEqual([
    { method: "PUT", path: "/pots/hsa/marks/txn-7", body: { kind: "not_hsa" } },
    { method: "DELETE", path: "/pots/hsa/marks/txn-7", body: undefined },
  ]);
});

test("forget removes an earlier account by name", async () => {
  hsa = { pot: { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical"] }, accountId: "hsa-1", accountProblem: null, earlierAccountIds: ["hsa-0"], limits: [] };
  await run("hsa", "forget", "--account", "Harborview");
  expect(writes).toEqual([{ method: "DELETE", path: "/pots/hsa/accounts/hsa-0", body: undefined }]);
});

test("help has the HSA group with one line per command, hidden with the charity pot extra off", () => {
  const group = APP_USAGE.split("\n\n").find((b) => b.startsWith("HSA\n"))!;
  const commands = group.split("\n").filter((l) => l.startsWith("skl hsa "));
  expect(commands.map((l) => l.split(" ")[2])).toEqual(["show", "on", "off", "forget", "limit", "categories", "mark"]);
  const all = { partner: true, charityPot: true, holidays: true, yearlyBills: true, taxEstimate: true, goals: true, whatif: true };
  expect(renderHouseholdUsage(all)).toContain("skl hsa show");
  expect(renderHouseholdUsage({ ...all, charityPot: false })).not.toContain("skl hsa");
});
