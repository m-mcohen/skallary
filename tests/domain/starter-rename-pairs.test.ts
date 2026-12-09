import { expect, test } from "vitest";
import { carryRenamedCategories } from "../../src/domain/starter-rename-pairs";

test("a remembered Gas follows the rename when the history has Gasoline and no Gas", () => {
  expect(carryRenamedCategories(["Gas", "Groceries", "Gas & Electric"], ["Gasoline", "Groceries", "Utilities"])).toEqual(["Gasoline", "Groceries", "Utilities"]);
});
test("a household that still has the old name (a skipped pair) keeps it", () => {
  expect(carryRenamedCategories(["Gas"], ["Gas", "Gasoline"])).toEqual(["Gas"]);
  expect(carryRenamedCategories(["Gas"], ["Gas", "Groceries"])).toEqual(["Gas"]);
  expect(carryRenamedCategories(["Gas"], ["Groceries"])).toEqual(["Gas"]);
});
test("nothing changes before the history has loaded, and other names are left alone", () => {
  const chosen = ["Gas"];
  expect(carryRenamedCategories(chosen, null)).toBe(chosen);
  expect(carryRenamedCategories(["Groceries"], ["Gasoline"])).toEqual(["Groceries"]);
});
