import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAppVerb } from "../../cli/app-verbs.js";
import { standardPack } from "../../src/domain/starter-pack.js";

let writes: { path: string; body: unknown }[];
let layout: unknown;
let out: string[];
let dashLayout: unknown;
// The page layout the Dashboard commands read; when unset, page reads answer with `layout`, as before.
let pageLayout: unknown;
let firstSteps: unknown;
// The starter packs the pack commands read, and what a preview says.
let packList: unknown;
let previewBody: unknown;
let previewPath: string | null;
// What the app answers when asked whether it is the sample, and how often it was asked.
let instance: () => Response;
let instanceAsks: number;

beforeEach(() => {
  writes = [];
  out = [];
  layout = { hidden: [], order: {} };
  dashLayout = { hidden: [], shownAnyway: [], sections: [], cards: {} };
  pageLayout = undefined;
  firstSteps = { show: true, enabled: true, dismissed: false, doneCount: 2, steps: [
    { id: "accounts", label: "Link a bank or add an account", href: "#/settings/connection", done: true },
    { id: "file", label: "File the transactions waiting for a category", href: "#/transactions/needs-category", done: true },
    { id: "budget", label: "Set up your budget", href: "#/budget/month", done: false },
    { id: "goal", label: "Add a goal or a wish-list item", href: "#/goals/goals", done: false },
    { id: "layout", label: "Choose your pages and Dashboard cards", href: "#/settings/layout", done: false },
  ] };
  packList = [
    { id: "standard-us-household", name: "Standard US household", description: "The standard set.", builtIn: true, categoryCount: 63, ruleCount: 69, problem: null },
    { id: "single-renter", name: "Single renter", description: "One person renting.", builtIn: true, categoryCount: 57, ruleCount: 65, problem: null },
    { id: "broken.json", name: "broken.json", description: "", builtIn: false, categoryCount: 0, ruleCount: 0, problem: "The file is not valid JSON." },
  ];
  previewBody = { categoriesAdded: 57, rulesAdded: 65, groups: "standard", note: null };
  previewPath = null;
  instance = () => new Response(JSON.stringify({ sample: false }));
  instanceAsks = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    // Every app verb first asks whether the app is the sample; unless a test says otherwise, it is not.
    if (new URL(url).pathname === "/api/instance") {
      instanceAsks++;
      return instance();
    }
    if (init.method === "GET") {
      const path = new URL(url).pathname;
      if (path.endsWith("/preview")) { previewPath = path + new URL(url).search; return new Response(JSON.stringify(previewBody)); }
      if (path.endsWith("/packs")) return new Response(JSON.stringify(packList));
      if (path.endsWith("/first-steps")) return new Response(JSON.stringify(firstSteps));
      if (path.endsWith("/settings/dashboard-layout")) return new Response(JSON.stringify(dashLayout));
      if (path.endsWith("/settings/page-layout") && pageLayout !== undefined) return new Response(JSON.stringify(pageLayout));
      return new Response(JSON.stringify(layout));
    }
    writes.push({ path: new URL(url).pathname, body: JSON.parse(String(init.body)) });
    if (new URL(url).pathname.endsWith("/settings/first-steps")) return new Response(JSON.stringify(firstSteps));
    return new Response(JSON.stringify(previewBody));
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
  expect(out).toEqual([
    "This was a dry run, so nothing was changed.",
    "Without --dry-run, the result would be: Goals is hidden. Its data is kept, and Settings, Pages and layout brings it back.",
  ]);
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
  layout = { hidden: ["notes"], order: { record: ["reports", "transactions", "accounts"] } };
  await run("pages", "reset");
  expect(writes[0].body).toEqual({ hidden: [], order: {} });
  expect(out).toEqual(["Notes is shown again in the sidebar. Every page is in its standard place in the sidebar."]);
});
test("pages reset with nothing to put back says so", async () => {
  await run("pages", "reset");
  expect(out).toEqual(["Nothing to put back: every page is shown, in its standard place in the sidebar."]);
});
test("pages reset --dry-run names what would come back and changes nothing", async () => {
  layout = { hidden: ["goals", "reports"], order: {} };
  await run("pages", "reset", "--dry-run");
  expect(writes).toEqual([]);
  expect(out).toEqual([
    "This was a dry run, so nothing was changed.",
    "Without --dry-run, the result would be: Reports is shown again in the sidebar. Every page is in its standard place in the sidebar. Goals stays hidden, because it is an extra you switched off. Turn it on in Settings, Pages and layout.",
  ]);
});
test("pages reset leaves Goals and What if switched off", async () => {
  layout = { hidden: ["goals", "whatif", "reports"], order: { plan: ["goals"] } };
  await run("pages", "reset");
  expect(writes[0].body).toEqual({ hidden: ["goals", "whatif"], order: {} });
  expect(out).toEqual(["Reports is shown again in the sidebar. Every page is in its standard place in the sidebar. Goals and What if stay hidden, because they are extras you switched off. Turn them on in Settings, Pages and layout."]);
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
test("dashboard show of disabled Goals explains restoration", async () => {
  pageLayout = { hidden: ["goals"], order: {} };
  dashLayout = { hidden: ["goals"], shownAnyway: [], sections: [], cards: {} };
  await expect(run("dashboard", "show", "Goals")).rejects.toThrow("Settings, Pages and layout");
  expect(writes).toEqual([]);
});
test("dashboard order sections needs every section once, and saves the order", async () => {
  await expect(run("dashboard", "order", "sections", "Goals")).rejects.toThrow('Name every section once: "Spending chart", ');
  await run("dashboard", "order", "sections", "Goals", "Spending chart", "This month and income", "Compare periods", "Waiting on you", "Yearly bills coming up", "Figures", "Recurring", "Budget figures");
  expect((writes[0].body as { sections: string[] }).sections).toEqual(["goals", "chart", "spending-income", "period-comparison", "waiting", "yearly", "tiles", "recurring", "budget"]);
  expect(out[0]).toMatch(/^The Dashboard now reads: Goals, Spending chart,/);
});
test("dashboard order of a section saves the card order and says how it reads", async () => {
  await run("dashboard", "order", "Figures", "Average spent, last 12 months", "Drawable", "Monthly budget", "Held back");
  expect((writes[0].body as { cards: unknown }).cards).toEqual({ tiles: ["trailing", "drawable", "burn", "held-back"] });
  expect(out).toEqual(["Figures now reads: Average spent, last 12 months, Drawable, Monthly budget, Held back."]);
  await expect(run("dashboard", "order", "Figures", "Drawable")).rejects.toThrow(/^Name every card in Figures once: "[^"]+"(, "[^"]+")*\.$/);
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
  expect(out[0]).toBe("This was a dry run, so nothing was changed.");
  expect(out.join("\n")).not.toMatch(/PUT|\/settings|\{/);
});

test("first-steps prints each step and the count", async () => {
  expect(await run("first-steps")).toBe(true);
  expect(out).toEqual([
    "[x] Link a bank or add an account",
    "[x] File the transactions waiting for a category",
    "[ ] Set up your budget",
    "[ ] Add a goal or a wish-list item",
    "[ ] Choose your pages and Dashboard cards",
    "2 of 5 done.",
  ]);
  expect(writes).toEqual([]);
});
test("first-steps says when the card is off", async () => {
  firstSteps = { ...(firstSteps as object), enabled: false, show: false };
  await run("first-steps");
  expect(out.at(-1)).toBe("The card is off. skl first-steps show turns it on.");
  out = [];
  firstSteps = { ...(firstSteps as object), enabled: true, dismissed: true };
  await run("first-steps");
  expect(out.at(-1)).toBe("The card is off. skl first-steps show turns it on.");
});
test("first-steps show sends enabled true", async () => {
  await run("first-steps", "show");
  expect(writes).toEqual([{ path: "/api/settings/first-steps", body: { enabled: true } }]);
  expect(out).toEqual(["The first steps card is on."]);
});
test("first-steps show says so when every step is done and the card stays out of sight", async () => {
  firstSteps = { ...(firstSteps as object), show: false, doneCount: 5 };
  await run("first-steps", "show");
  expect(out).toEqual(["The first steps card is switched on, but every step is already done, so the Dashboard does not show it."]);
});
test("first-steps show says the card waits for setup to finish", async () => {
  firstSteps = { ...(firstSteps as object), show: false };
  await run("first-steps", "show");
  expect(out).toEqual(["The first steps card is switched on. It shows on the Dashboard once setup is finished."]);
});
test("first-steps hide sends enabled false, and a dry run sends nothing", async () => {
  await run("first-steps", "hide");
  expect(writes).toEqual([{ path: "/api/settings/first-steps", body: { enabled: false } }]);
  writes = [];
  await run("first-steps", "hide", "--dry-run");
  expect(writes).toEqual([]);
});
test("first-steps with another word is refused with the usage", async () => {
  await expect(run("first-steps", "maybe")).rejects.toThrow("skl first-steps");
});

function packFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "skl-pack-"));
  const file = join(dir, "mine.json");
  writeFileSync(file, content);
  return file;
}
test("pack list names each pack and any file that cannot be used", async () => {
  await run("pack", "list");
  expect(out).toEqual([
    "Standard US household (standard-us-household): 63 categories, 69 rules. The standard set.",
    "Single renter (single-renter): 57 categories, 65 rules. One person renting.",
    "broken.json: cannot be used. The file is not valid JSON.",
  ]);
});
test("pack check on a good file says it is fine and calls no app", async () => {
  const file = packFile(JSON.stringify(standardPack()));
  expect(await run("pack", "check", file)).toBe(true);
  const std = standardPack();
  expect(out).toEqual([`The pack "Standard US household" is fine: ${std.categories.length} categories, ${std.rules.length} rules, ${std.groups.length} groups.`]);
  expect(fetch).not.toHaveBeenCalled();
});
test("pack check on a broken file gives the message and fails", async () => {
  await expect(run("pack", "check", packFile("{"))).rejects.toThrow("The file is not valid JSON.");
  await expect(run("pack", "check", join(tmpdir(), "no-such-pack-file.json"))).rejects.toThrow("could not be read");
  expect(fetch).not.toHaveBeenCalled();
});
test("pack apply previews first, then applies", async () => {
  await run("pack", "apply", "Single renter");
  expect(previewPath).toBe("/api/packs/single-renter/preview?choice=standard-rules");
  expect(writes).toEqual([{ path: "/api/packs/single-renter/apply", body: { choice: "standard-rules" } }]);
  expect(out[0]).toBe("This would add 57 categories and 65 rules.");
  expect(out.at(-2)).toBe("Added 57 categories and 65 rules.");
  expect(out.at(-1)).toBe("New store rules are listed under Settings, Bank connection, and a new category shows in Settings, Mappings once a purchase is filed under it.");
});
test("pack apply --dry-run names what it would add, says what the groups change means, and sends no POST", async () => {
  const note = "It would also make the pack's groups your lifestyle groups, the headings What if gathers spending lines under. No amounts would change.";
  previewBody = { categoriesAdded: 2, rulesAdded: 2, groups: "saved", note, categories: ["Rent", "Pets"], rules: [{ name: "Costco", category: "Groceries" }, { name: "Uber", category: "Taxi & Ride Shares" }] };
  await run("pack", "apply", "single-renter", "--dry-run");
  expect(writes).toEqual([]);
  expect(out).toEqual([
    "It would add 2 categories: Rent and Pets.",
    "It would add 2 rules that file purchases for you: Costco under Groceries and Uber under Taxi & Ride Shares.",
    note,
    "This was a dry run, so nothing was changed.",
  ]);
  expect(out.at(-1)).toBe("This was a dry run, so nothing was changed.");
  expect(out.join("\n")).not.toMatch(/POST|\/packs/);
});
test("pack apply --rules none says no rules would be added, unlike the default preview", async () => {
  previewBody = { categoriesAdded: 1, rulesAdded: 0, groups: "standard", note: null, categories: ["Pets"], rules: [] };
  await run("pack", "apply", "single-renter", "--rules", "none", "--dry-run");
  expect(out).toEqual(["It would add 1 category: Pets.", "No rules for filing purchases would be added, as --rules none asks.", "This was a dry run, so nothing was changed."]);
});
test("pack apply --rules none sends categories-only", async () => {
  await run("pack", "apply", "single-renter", "--rules", "none");
  expect(previewPath).toContain("choice=categories-only");
  expect(writes).toEqual([{ path: "/api/packs/single-renter/apply", body: { choice: "categories-only" } }]);
});
test("pack apply refuses an unknown pack, a pack with a problem, and a bad --rules word", async () => {
  await expect(run("pack", "apply", "nope")).rejects.toThrow('There is no starter pack called "nope". Run skl pack list.');
  await expect(run("pack", "apply", "broken.json")).rejects.toThrow("The file is not valid JSON.");
  await expect(run("pack", "apply", "single-renter", "--rules", "some")).rejects.toThrow("--rules is all or none.");
  expect(writes).toEqual([]);
});

// The new commands go through the same check as every app command: the app must say whether it is the
// sample before anything is read or changed.
const commands: string[][] = [
  ["pages", "hide", "Goals"],
  ["dashboard", "hide", "Monthly budget"],
  ["first-steps", "show"],
  ["pack", "apply", "Single renter"],
];

test.each(commands)("%s %s asks the app whether it is the sample first", async (...words) => {
  await run(...words);
  expect(instanceAsks).toBe(1);
});

test.each(commands)("%s %s is refused, and sends nothing, when the app cannot say whether it is the sample", async (...words) => {
  instance = () => new Response("{}", { status: 500 });
  await expect(run(...words)).rejects.toThrow("did not say whether it holds the sample or your own data, so nothing was read or changed.");
  expect(writes).toEqual([]);
});

test.each(commands)("%s %s is refused, and sends nothing, when the app's answer is not a yes or no", async (...words) => {
  instance = () => new Response(JSON.stringify({ sample: "yes" }));
  await expect(run(...words)).rejects.toThrow("did not say whether it holds the sample or your own data");
  expect(writes).toEqual([]);
});

test.each(commands)("%s %s in the sample commands window is refused when the app is not the sample", async (...words) => {
  await expect(runAppVerb(words, { ...ctx(), sample: true }, "2026-11-20")).rejects.toThrow("That is not the sample app, so nothing was done.");
  expect(writes).toEqual([]);
});

test("pack apply selects an exact id before a matching name", async () => {
  packList = [
    { id: "alpha", name: "student-flat", problem: null },
    { id: "student-flat", name: "Student", problem: null },
  ];
  await run("pack", "apply", "student-flat");
  expect(writes).toEqual([{ path: "/api/packs/student-flat/apply", body: { choice: "standard-rules" } }]);
});

test("pack apply refuses an ambiguous name before preview or writing", async () => {
  packList = [{ id: "alpha", name: "Student", problem: null }, { id: "beta", name: "student", problem: null }];
  await expect(run("pack", "apply", " Student ")).rejects.toThrow('More than one starter pack is called " Student ". Use its id from skl pack list.');
  expect(writes).toEqual([]);
  expect(previewPath).toBeNull();
});

test("the list commands print one JSON value with --json", async () => {
  layout = { hidden: ["goals"], order: {} };
  await run("pages", "list", "--json");
  const pages = JSON.parse(out.join("\n"));
  expect(pages.find((g: { group: string }) => g.group === "Plan").pages).toContainEqual({ id: "goals", name: "Goals", hidden: true });
  out = [];
  dashLayout = { hidden: ["burn"], shownAnyway: [], sections: [], cards: {} };
  pageLayout = { hidden: ["goals"], order: {} };
  await run("dashboard", "list", "--json");
  const cards = JSON.parse(out.join("\n")).flatMap((x: { cards: unknown[] }) => x.cards);
  expect(cards).toContainEqual({ id: "burn", name: "Monthly budget", hidden: true, hiddenWithPage: null });
  expect(cards).toContainEqual(expect.objectContaining({ name: "Goals", hiddenWithPage: "Goals" }));
  out = [];
  await run("pack", "list", "--json");
  expect(JSON.parse(out.join("\n"))).toEqual(packList);
  expect(writes).toEqual([]);
});
