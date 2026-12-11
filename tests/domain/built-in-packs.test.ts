// tests/domain/built-in-packs.test.ts -- the three packs shipped in packs/ are valid, and the standard
// one cannot drift from the starter set in code.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parsePackText, standardPack, type StarterPack } from "../../src/domain/starter-pack";
import { applyRules, type CategorizationRule } from "../../src/domain/rules";
import { parseDollarsToCents } from "../../src/domain/money";
import type { NormalizedTxn } from "../../src/domain/types";

const read = (id: string) => readFileSync(join("packs", `${id}.json`), "utf8");
const names = (id: string) => (parsePackText(read(id)) as StarterPack).categories.map((c) => c.name);

test.each(["standard-us-household", "single-renter", "family-with-a-mortgage"])("%s files invented merchant examples without confusing transit, food and general shopping", (id) => {
  const pack = parsePackText(read(id)) as StarterPack;
  const rules: CategorizationRule[] = pack.rules.map((r, i) => ({ id: i, priority: 1000, memoContains: r.match, action: "categorize", toCategory: r.category }));
  const examples: [string, string | null][] = [
    ["SUBWAY RESTAURANT 012", "Restaurants & Bars"], ["CITY SUBWAY TICKET", null],
    ["WALMART ELECTRONICS 012", "Shopping"], ["WALMART 012", "Shopping"], ["WALMARTER EXAMPLE", null],
    ["TRADER JOES 012", "Groceries"], ["TRADER JOE'S 012", "Groceries"], ["TRADER JOESON EXAMPLE", null],
    ["UBER EATS 012", "Restaurants & Bars"], ["UBER TRIP 012", "Taxi & Ride Shares"], ["UBERSON EXAMPLE", null],
    ["SHELL 012", "Gasoline"], ["SHELLFISH EXAMPLE", null], ["BP 012", "Gasoline"], ["BPO EXAMPLE", null],
    ["AMZN 012", "Shopping"], ["AMZNEXAMPLE", null], ["TARGET 012", "Shopping"], ["TARGETED EXAMPLE", null],
  ];
  const rows: NormalizedTxn[] = examples.map(([memo], i) => ({ sourceTransactionId: `invented-${i}`, accountId: "invented", date: "2026-10-01", amountCents: parseDollarsToCents("-3"), sourceCategory: null, merchant: null, memo, isTransfer: false, sourceUpdatedAt: null }));
  expect(applyRules(rows, rules).map((r) => [r.memo, r.sourceCategory])).toEqual(examples);
});

test.each(["standard-us-household", "single-renter", "family-with-a-mortgage"])("%s is a valid pack whose id is its file name", (id) => {
  const pack = parsePackText(read(id));
  expect(typeof pack).not.toBe("string");
  expect((pack as StarterPack).id).toBe(id);
});

test("the standard pack file is exactly the standard pack in code", () => {
  expect(parsePackText(read("standard-us-household"))).toEqual(standardPack());
});

test("single renter has no child care and family has no rent", () => {
  const single = names("single-renter");
  for (const gone of ["Mortgage", "Home Improvement", "Child Care", "Education", "Auto Payment", "Life Insurance"]) expect(single).not.toContain(gone);
  expect(single).toContain("Rent");
  const family = names("family-with-a-mortgage");
  expect(family).not.toContain("Rent");
  expect(family).not.toContain("Renter's Insurance");
  for (const added of ["Home Insurance", "Property Tax", "Kids' Activities", "School Costs"]) expect(family).toContain(added);
});

test("every rule of a pack files into a category the pack keeps", () => {
  for (const id of ["single-renter", "family-with-a-mortgage"]) {
    const pack = parsePackText(read(id)) as StarterPack;
    expect(pack.rules.length).toBeGreaterThan(40);
    const have = new Set(pack.categories.map((c) => c.name));
    expect(pack.rules.every((r) => have.has(r.category))).toBe(true);
  }
});

test.each(["standard-us-household", "single-renter", "family-with-a-mortgage"])("%s names the fuel and utility lines Gasoline and Utilities, with Water separate", (id) => {
  const pack = parsePackText(read(id)) as StarterPack;
  const all = [...pack.categories.map((c) => c.name), ...pack.groups.flatMap((g) => g.categories), ...pack.rules.map((r) => r.category)];
  expect(all).not.toContain("Gas");
  expect(all).not.toContain("Gas & Electric");
  expect(pack.categories.map((c) => c.name)).toEqual(expect.arrayContaining(["Gasoline", "Utilities", "Water"]));
});
