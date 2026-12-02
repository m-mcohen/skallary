import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runAppVerb } from "../../cli/app-verbs.js";

let writes: any[];
let plans: any[];
beforeEach(() => {
  writes = [];
  plans = [{ id: "p", startDate: "2026-01-01", endDate: "2026-12-31" }];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === "GET") return new Response(JSON.stringify(url.endsWith("/plans") ? plans : [{ id: "trip" }]));
    writes.push({ path: new URL(url).pathname, body: JSON.parse(String(init.body)) });
    return new Response("{}");
  }));
});
afterEach(() => vi.unstubAllGlobals());
const run = (...args: string[]) => runAppVerb(args, { base: "http://127.0.0.1:4357", dryRun: false, out: () => {} }, "2026-11-20");
test("wishlist add with two words posts a slug id", async () => {
  expect(await run("wishlist", "add", "Trip", "2000", "--priority", "3")).toBe(true);
  expect(writes).toEqual([{ path: "/api/wishlist", body: { id: "trip-2", name: "Trip", costCents: 200000, kind: "wish", priority: 3, targetDate: null, planningCategory: null } }]);
});
test("three words keeps the old form", async () => {
  expect(await run("wishlist", "add", "trip", "Trip", "2000")).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});
test("wishlist list stays the file verb", async () => {
  expect(await run("wishlist", "list")).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});
test("wishlist add works before a budget year exists", async () => {
  plans = [];
  expect(await run("wishlist", "add", "Trip", "2000")).toBe(true);
  expect(writes).toEqual([{ path: "/api/wishlist", body: { id: "trip-2", name: "Trip", costCents: 200000, kind: "wish", priority: 0, targetDate: null, planningCategory: null } }]);
});
test("the reply names the screen by its label in the app", async () => {
  const lines: string[] = [];
  await runAppVerb(["wishlist", "add", "Trip", "2000"], { base: "http://127.0.0.1:4357", dryRun: false, out: (l: string) => lines.push(l) }, "2026-11-20");
  expect(lines.join("\n")).toContain("Open Goals, Wish List to see it.");
});
