import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runAppVerb } from "../../cli/app-verbs.js";

let writes: { path: string; body: unknown }[];
let layout: unknown;
let out: string[];
beforeEach(() => {
  writes = [];
  out = [];
  layout = { hidden: [], order: {} };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === "GET") return new Response(JSON.stringify(layout));
    writes.push({ path: new URL(url).pathname, body: JSON.parse(String(init.body)) });
    return new Response("{}");
  }));
});
afterEach(() => vi.unstubAllGlobals());
const ctx = (dryRun = false) => ({ base: "http://127.0.0.1:4357", dryRun, out: (l: string) => out.push(l) });
const run = (...args: string[]) => runAppVerb(args, ctx(args.includes("--dry-run")), "2026-11-20");

test("pages hide sends the whole layout with the page hidden", async () => {
  expect(await run("pages", "hide", "Goals")).toBe(true);
  expect(writes).toEqual([{ path: "/api/settings/page-layout", body: { hidden: ["goals"], order: {} } }]);
  expect(out).toEqual(["Goals is hidden. Its data is kept, and Settings, Pages and layout brings it back."]);
});
test("pages hide Dashboard is refused in the domain's words and sends nothing", async () => {
  await expect(run("pages", "hide", "dashboard")).rejects.toThrow("The Dashboard cannot be hidden.");
  expect(writes).toEqual([]);
});
test("pages hide What if is allowed and prints the usual words only", async () => {
  expect(await run("pages", "hide", "What if")).toBe(true);
  expect(writes).toEqual([{ path: "/api/settings/page-layout", body: { hidden: ["whatif"], order: {} } }]);
  expect(out).toEqual(["What if is hidden. Its data is kept, and Settings, Pages and layout brings it back."]);
});
test("--dry-run reads but does not write", async () => {
  await run("pages", "hide", "Goals", "--dry-run");
  expect(writes).toEqual([]);
  expect(out.join("\n")).toContain("Would send PUT /settings/page-layout");
});
test("pages show brings a page back", async () => {
  layout = { hidden: ["goals", "notes"], order: {} };
  await run("pages", "show", "Goals");
  expect(writes[0].body).toEqual({ hidden: ["notes"], order: {} });
  expect(out).toEqual(["Goals is shown."]);
});
test("an unknown page is named", async () => {
  await expect(run("pages", "hide", "Nothing")).rejects.toThrow('There is no page called "Nothing". Run skl pages list.');
});
test("pages order saves the new order and says how the group reads", async () => {
  await run("pages", "order", "record", "Reports", "Transactions", "Accounts");
  expect(writes[0].body).toEqual({ hidden: [], order: { record: ["reports", "transactions", "accounts"] } });
  expect(out).toEqual(["Record now reads: Dashboard, Reports, Transactions, Accounts."]);
});
test("pages order needs every page of the group", async () => {
  await expect(run("pages", "order", "plan", "Goals")).rejects.toThrow("Name every page in Plan once: Budget, Recurring, Goals.");
  await expect(run("pages", "order", "plan", "Goals", "Goals", "Budget")).rejects.toThrow("Name every page in Plan once");
});
test("pages reset puts the standard layout back", async () => {
  await run("pages", "reset");
  expect(writes[0].body).toEqual({ hidden: [], order: {} });
  expect(out).toEqual(["Every page is shown, in the standard order."]);
});
test("pages list shows each group, and hidden pages", async () => {
  layout = { hidden: ["goals"], order: {} };
  await run("pages", "list");
  expect(out).toContain("Plan");
  expect(out).toContain("  Goals (hidden)");
  expect(out).toContain("  Budget");
});
test("an unknown first word is not ours", async () => {
  expect(await run("plan", "list")).toBe(false);
});
