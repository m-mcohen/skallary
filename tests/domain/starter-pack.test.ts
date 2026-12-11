// tests/domain/starter-pack.test.ts -- the starter pack format and the checks a hand-written file must pass.
import { expect, test } from "vitest";
import {
  LOCKED_SIDES, MAX_PACK_BYTES, PACK_INCOME_NAMES, PACK_SAVING_NAMES, cleanStarterPack, packGroupsToLifestyle,
  packRulesAsStarter, parsePackText, sameGroups, standardPack, type StarterPack,
} from "../../src/domain/starter-pack";
import { STANDARD_CATEGORIES, STARTER_RULES } from "../../src/domain/starter-set";
import { STARTER_LIFESTYLE_GROUPS } from "../../src/domain/lifestyle-groups";
import { SAVING_CATEGORIES } from "../../src/domain/savings";
import { isIncomeCategory } from "../../src/domain/dedup";

/** The standard pack with one change made to a copy. */
function changed(edit: (p: StarterPack) => void): StarterPack {
  const p = JSON.parse(JSON.stringify(standardPack())) as StarterPack;
  edit(p);
  return p;
}
const indexOf = (p: StarterPack, name: string) => p.categories.findIndex((c) => c.name === name);

test("reserved category names and references use their standard spelling", () => {
  const p = changed((p) => {
    p.categories.forEach((c) => { if (["Charity", ...PACK_INCOME_NAMES, ...PACK_SAVING_NAMES].includes(c.name)) c.name = c.name.toLowerCase(); });
    p.groups = [{ name: "Giving", categories: ["charity"] }];
    p.rules = [{ id: "giving", name: "Example Giving", match: "example giving", category: "charity" }];
  });
  const result = cleanStarterPack(p) as StarterPack;
  expect(result.categories.map((c) => c.name)).toEqual(standardPack().categories.map((c) => c.name));
  expect(result.groups[0].categories).toEqual(["Charity"]);
  expect(result.rules[0].category).toBe("Charity");
});

test("two rules cannot match the same text after trimming and ignoring capitals", () => {
  const p = changed((p) => { p.rules = [
    { id: "food", name: "Example Market", match: "example market", category: "Groceries" },
    { id: "shopping", name: "Example Market", match: " Example Market ", category: "Shopping" },
  ]; });
  expect(cleanStarterPack(p)).toBe('Rule 2 ("Example Market") matches the same text as rule 1. Keep just one of them.');
});

test("duplicate JSON keys, including escaped keys, are refused in each object", () => {
  const text = JSON.stringify(standardPack());
  expect(parsePackText(text.replace('"format":1', '"format":1,"format":1'))).toBe('The file repeats the key "format" in one object. Keep just one value.');
  const duplicateRule = text.replace('"category":"Groceries"', '"category":"Groceries","cate\\u0067ory":"Shopping"');
  expect(parsePackText(duplicateRule)).toBe('The file repeats the key "category" in one object. Keep just one value.');
  expect(parsePackText(text)).toEqual(standardPack());
});

test("the standard pack is valid and holds exactly today's starter set", () => {
  const p = standardPack();
  expect(cleanStarterPack(p)).toEqual(p);
  expect(p.categories).toEqual(STANDARD_CATEGORIES.map(({ name, side }) => ({ name, side })));
  expect(packRulesAsStarter(p)).toEqual([...STARTER_RULES]);
  expect(sameGroups(p.groups, STARTER_LIFESTYLE_GROUPS)).toBe(true);
});

test("a pack's groups become numbered lifestyle groups, in order", () => {
  const g = packGroupsToLifestyle([{ name: "A", categories: ["x"] }, { name: "B", categories: [] }]);
  expect(g).toEqual([{ id: 1, name: "A", categories: ["x"] }, { id: 2, name: "B", categories: [] }]);
  expect(sameGroups([{ name: "A", categories: ["x"] }], [{ id: 1, name: "A", categories: ["y"] }])).toBe(false);
});

test("a file that is not JSON, is too large, or lacks the format number is refused", () => {
  expect(parsePackText("{")).toBe("The file is not valid JSON.");
  expect(parsePackText(" ".repeat(MAX_PACK_BYTES + 1))).toBe("The file is larger than 256 KB.");
  expect(cleanStarterPack({ ...standardPack(), format: 2 })).toBe('A pack needs "format": 1.');
});

test("a file saved with a byte order mark still reads", () => {
  expect(parsePackText("\uFEFF" + JSON.stringify(standardPack()))).toEqual(standardPack());
});

test("a missing locked category, and a locked category on the wrong side, are named", () => {
  expect(cleanStarterPack(changed((p) => { p.categories = p.categories.filter((c) => c.name !== "Charity"); })))
    .toBe('The pack needs the category "Charity". The app\'s figures read it by name.');
  expect(cleanStarterPack(changed((p) => { p.categories[indexOf(p, "Charity")].side = "income"; })))
    .toBe('"Charity" must be a spending category.');
  expect(cleanStarterPack(changed((p) => { p.categories[indexOf(p, "Investing")].side = "spending"; })))
    .toBe('"Investing" must be a saving category.');
  expect(cleanStarterPack(changed((p) => { p.categories[indexOf(p, "Paychecks")].side = "spending"; })))
    .toBe('"Paychecks" must be an income category.');
});

test("two category names that differ only in capitals are refused", () => {
  const p = changed((x) => { x.categories.push({ name: "groceries", side: "spending" }); });
  const first = indexOf(p, "Groceries") + 1;
  expect(cleanStarterPack(p)).toBe(`Category ${p.categories.length} ("groceries") has the same name as category ${first} ("Groceries").`);
});

test("a group or a rule that names a category the pack lacks is refused", () => {
  const g = changed((p) => { p.groups[2].categories.push("Take-out"); });
  expect(cleanStarterPack(g)).toBe('Group 3 ("Food") lists "Take-out", which is not one of the pack\'s categories.');
  const r = changed((p) => { p.rules[1].category = "Grocery"; });
  expect(cleanStarterPack(r)).toBe('Rule 2 ("Costco") files into "Grocery", which is not one of the pack\'s categories.');
});

test("a two-letter match is allowed and a one-letter match is refused", () => {
  const p = standardPack();
  expect(p.rules.some((r) => r.match === "bp")).toBe(true);
  const one = { ...p, rules: p.rules.map((r, i) => (i === 4 ? { ...r, name: "G", match: "g" } : r)) };
  expect(cleanStarterPack(one)).toBe('Rule 5 ("G") matches "g". A match needs at least 2 characters, or it would file almost everything.');
  const spaces = { ...p, rules: p.rules.map((r, i) => (i === 4 ? { ...r, name: "G", match: " g " } : r)) };
  expect(typeof cleanStarterPack(spaces)).toBe("string");
});

test("an income or saving name the figures would not read that way is refused", () => {
  const wages = changed((p) => { p.categories[indexOf(p, "Other Income")] = { name: "Wages", side: "income" }; });
  expect(cleanStarterPack(wages)).toBe(
    'Category 4 ("Wages") is marked income. Income categories are Paychecks, Interest, Dividends and Other Income; the app\'s figures read no other name as income.',
  );
  const fund = changed((p) => { p.categories.push({ name: "Emergency Fund", side: "saving" }); });
  expect(cleanStarterPack(fund)).toBe(
    `Category ${fund.categories.length} ("Emergency Fund") is marked saving. Saving categories are Investing and Retirement; the app's figures read no other name as saving.`,
  );
  const side = changed((p) => { p.categories.push({ name: "Side Income", side: "spending" }); });
  expect(cleanStarterPack(side)).toBe(
    `Category ${side.categories.length} ("Side Income") is marked spending, but the app's figures would count that name as income. Give it another name.`,
  );
});

test("a rule that skips a name not containing its match is refused", () => {
  const p = changed((x) => { const i = x.rules.findIndex((r) => r.id === "uber"); x.rules[i].skips = "Lyft"; });
  const n = p.rules.findIndex((r) => r.id === "uber") + 1;
  expect(cleanStarterPack(p)).toBe(`Rule ${n} ("Uber") skips "Lyft", which does not contain its match "uber".`);
});

test("every side a valid pack declares is the side the figures read", () => {
  for (const c of standardPack().categories) {
    if (c.side === "income") expect(PACK_INCOME_NAMES).toContain(c.name);
    if (c.side === "saving") expect(PACK_SAVING_NAMES).toEqual([...SAVING_CATEGORIES]);
    if (c.side === "spending") expect(isIncomeCategory(c.name)).toBe(false);
  }
  expect(Object.keys(LOCKED_SIDES).sort()).toEqual(["Charity", "Dividends", "Interest", "Investing", "Paychecks", "Retirement"]);
});

test("a pack's additions read as plain sentences, one entry per store", async () => {
  const { packAdditions, packAdditionWords } = await import("../../src/domain/starter-pack");
  const a = packAdditions(["Pets"], [{ name: "Costco", planningCategory: "Groceries" }, { name: "Costco", planningCategory: "Groceries" }]);
  expect(a).toEqual({ categories: ["Pets"], rules: [{ name: "Costco", category: "Groceries" }], unfiled: [] });
  expect(packAdditionWords(a, false)).toEqual(["It would add 1 category: Pets.", "It would add 1 rule that files purchases for you: Costco under Groceries."]);
  expect(packAdditionWords({ categories: [], rules: [], unfiled: [] }, true)).toEqual(["No new categories: you already have every category in this pack.", "No new rules for filing purchases."]);
});
