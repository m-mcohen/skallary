import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runAppVerb } from "../../cli/app-verbs.js";

let writes: { path: string; body: unknown }[];
let layout: unknown;
let out: string[];
let dashLayout: unknown;
// The page layout the Dashboard commands read; when unset, page reads answer with `layout`, as before.
let pageLayout: unknown;

beforeEach(() => {
  writes = [];
  out = [];
  layout = { hidden: [], order: {} };
  dashLayout = { hidden: [], shownAnyway: [], sections: [], cards: {} };
  pageLayout = undefined;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    // Every app verb first asks whether the app is the sample; this one is not.
    if (new URL(url).pathname === "/api/instance") return new Response(JSON.stringify({ sample: false }));
    if (init.method === "GET") {
      const path = new URL(url).pathname;
      if (path.endsWith("/settings/dashboard-layout")) return new Response(JSON.stringify(dashLayout));
      if (path.endsWith("/settings/page-layout") && pageLayout !== undefined) return new Response(JSON.stringify(pageLayout));
      return new Response(JSON.stringify(layout));
    }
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

test("dashboard hide sends the whole layout", async () => {
  expect(await run("dashboard", "hide", "Monthly budget")).toBe(true);
  expect(writes).toEqual([{ path: "/api/settings/dashboard-layout", body: { hidden: ["burn"], shownAnyway: [], sections: [], cards: {} } }]);
  expect(out).toEqual(["Monthly budget is hidden on the Dashboard. Customize on the Dashboard brings it back."]);
});
test("dashboard order of one section keeps cards in it", async () => {
  await expect(run("dashboard", "order", "Figures", "Income")).rejects.toThrow('"Income" is not in Figures.');
  expect(writes).toEqual([]);
});
test("dashboard show of a card whose page is hidden shows it anyway", async () => {
  pageLayout = { hidden: ["goals"], order: {} };
  dashLayout = { hidden: ["goals"], shownAnyway: [], sections: [], cards: {} };
  await run("dashboard", "show", "Goals");
  expect(writes[0].body).toEqual({ hidden: [], shownAnyway: ["goals"], sections: [], cards: {} });
  expect(out).toEqual(["Goals is shown."]);
});
test("dashboard order sections needs every section once, and saves the order", async () => {
  await expect(run("dashboard", "order", "sections", "Goals")).rejects.toThrow("Name every section once: Spending chart,");
  await run("dashboard", "order", "sections", "Goals", "Spending chart", "This month and income", "Waiting on you", "Yearly bills coming up", "Figures", "Recurring", "Budget figures");
  expect((writes[0].body as { sections: string[] }).sections).toEqual(["goals", "chart", "spending-income", "waiting", "yearly", "tiles", "recurring", "budget"]);
  expect(out[0]).toMatch(/^The Dashboard now reads: Goals, Spending chart,/);
});
test("dashboard order of a section saves the card order and says how it reads", async () => {
  await run("dashboard", "order", "Figures", "Average spent, last 12 months", "Drawable", "Monthly budget", "Held back");
  expect((writes[0].body as { cards: unknown }).cards).toEqual({ tiles: ["trailing", "drawable", "burn", "held-back"] });
  expect(out).toEqual(["Figures now reads: Average spent, last 12 months, Drawable, Monthly budget, Held back."]);
  await expect(run("dashboard", "order", "Figures", "Drawable")).rejects.toThrow("Name every card in Figures once:");
});
test("dashboard list shows sections, hidden cards, and cards hidden with their page", async () => {
  dashLayout = { hidden: ["burn"], shownAnyway: [], sections: [], cards: {} };
  pageLayout = { hidden: ["goals"], order: {} };
  await run("dashboard", "list");
  expect(out).toContain("Figures");
  expect(out).toContain("  Monthly budget (hidden)");
  expect(out).toContain("  Goals (hidden with the Goals page)");
});
test("dashboard reset puts the standard layout back; an unknown card is named", async () => {
  await run("dashboard", "reset");
  expect(writes[0].body).toEqual({ hidden: [], shownAnyway: [], sections: [], cards: {} });
  expect(out).toEqual(["Every card is back in the standard order. A card that belongs to a hidden page stays hidden with that page."]);
  await expect(run("dashboard", "hide", "Nothing")).rejects.toThrow('There is no Dashboard card called "Nothing". Run skl dashboard list.');
});
test("dashboard --dry-run reads but does not write", async () => {
  await run("dashboard", "hide", "Monthly budget", "--dry-run");
  expect(writes).toEqual([]);
  expect(out.join("\n")).toContain("Would send PUT /settings/dashboard-layout");
});
