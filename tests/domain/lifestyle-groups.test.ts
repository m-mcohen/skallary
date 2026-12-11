import { describe, expect, test } from "vitest";
import { OTHER_GROUP, STARTER_LIFESTYLE_GROUPS, groupFor } from "../../src/domain/lifestyle-groups";
import { composeViewLines } from "../../src/domain/lifestyle-view";
import type { BudgetLine } from "../../src/domain/plan-types";
import { demoBudgetLines } from "../demo";

const line = (cat: string, cents: number): BudgetLine => ({ planId: "p1", planningCategory: cat, period: null, amountCents: cents });

describe("lifestyle groups", () => {
  test("groups come from the saved list, the starter groups when none is saved, Other when unmatched", () => {
    const saved = [{ id: 1, name: "Home", categories: ["Rent"] }];
    expect(groupFor("Rent", saved).name).toBe("Home");
    expect(groupFor("Rent").id).toBe(STARTER_LIFESTYLE_GROUPS.find((g) => g.categories.includes("Rent"))!.id);
    expect(groupFor("Unknown line", saved)).toBe(OTHER_GROUP);
  });

  test("the starter groups use Gasoline and Utilities, and the sample budget's renamed lines have a group", () => {
    const names = STARTER_LIFESTYLE_GROUPS.flatMap((g) => g.categories);
    expect(names).toContain("Gasoline");
    expect(names).toContain("Utilities");
    expect(names).not.toContain("Gas");
    expect(names).not.toContain("Gas & Electric");
    expect(groupFor("Gasoline").name).toBe("Transportation");
    expect(groupFor("Utilities").name).toBe("Housing");
    expect(groupFor("Water").name).toBe("Housing");
    const renamed = demoBudgetLines().map((l) => l.planningCategory).filter((n) => ["Gasoline", "Utilities", "Water"].includes(n));
    expect(renamed).toHaveLength(3);
    for (const name of renamed) expect(groupFor(name), name).not.toBe(OTHER_GROUP);
  });

  test("the old names Gas and Gas & Electric still group with Transportation and Housing in the starter groups", () => {
    expect(groupFor("Gas").name).toBe("Transportation");
    expect(groupFor("Gas & Electric").name).toBe("Housing");
    expect(groupFor("Gas")).toBe(groupFor("Gasoline"));
    expect(groupFor("Gas & Electric")).toBe(groupFor("Utilities"));
    // A saved list is taken as written: the old names are not guessed into it.
    const saved = [{ id: 1, name: "Home", categories: ["Utilities"] }];
    expect(groupFor("Gas & Electric", saved)).toBe(OTHER_GROUP);
    // The Lifestyle view of a household still on the old names puts them in their groups, not Other.
    const groups = composeViewLines([line("Gas", 10_000), line("Gas & Electric", 12_000)], null, "2026-10");
    expect(groups.map((g) => [g.name, g.lines.map((l) => l.planningCategory)])).toEqual([["Housing", ["Gas & Electric"]], ["Transportation", ["Gas"]]]);
  });

  test("the view uses the saved groups: their names and order, Other numbered after them", () => {
    const saved = [
      { id: 1, name: "Basics", categories: ["Groceries"] },
      { id: 2, name: "Home", categories: ["Rent"] },
    ];
    const groups = composeViewLines([line("Rent", 100_000), line("Groceries", 50_000), line("Odd one", 1_000)], null, "2026-10", saved);
    expect(groups.map((g) => [g.number, g.name])).toEqual([["1", "Basics"], ["2", "Home"], ["3", "Other"]]);
    expect(groups[2].lines[0]).toMatchObject({ planningCategory: "Odd one", number: "3.1" });
  });
});
