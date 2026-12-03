// tests/domain/built-in-packs.test.ts -- the three packs shipped in packs/ are valid, and the standard
// one cannot drift from the starter set in code.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parsePackText, standardPack, type StarterPack } from "../../src/domain/starter-pack";

const read = (id: string) => readFileSync(join("packs", `${id}.json`), "utf8");
const names = (id: string) => (parsePackText(read(id)) as StarterPack).categories.map((c) => c.name);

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
