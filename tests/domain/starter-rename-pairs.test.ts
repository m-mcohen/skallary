import { expect, test } from "vitest";
import { carryRenamedCategories } from "../../src/domain/starter-rename-pairs";

const ran = { Gas: "Gasoline", "Gas & Electric": "Utilities" };

test("a remembered Gas follows the rename when the mappings show it ran", () => {
  expect(carryRenamedCategories(["Gas", "Groceries", "Gas & Electric"], ran)).toEqual(["Gasoline", "Groceries", "Utilities"]);
});
test("a skipped pair, or a household's own mapping, keeps the old name", () => {
  expect(carryRenamedCategories(["Gas"], {})).toEqual(["Gas"]);
  expect(carryRenamedCategories(["Gas"], { Gas: "Car costs" })).toEqual(["Gas"]);
  expect(carryRenamedCategories(["Gas & Electric"], { Gas: "Gasoline" })).toEqual(["Gas & Electric"]);
});
test("nothing changes before the mappings have loaded, and other names are left alone", () => {
  const chosen = ["Gas"];
  expect(carryRenamedCategories(chosen, null)).toBe(chosen);
  expect(carryRenamedCategories(["Groceries"], ran)).toEqual(["Groceries"]);
});
