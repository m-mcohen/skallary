// tests/domain/household.test.ts
import { expect, test } from "vitest";
import { toOwnerSlot } from "../../src/domain/household";

test("an owner code outside the three slots reads as the partner slot", () => {
  expect(["me", "partner", "joint"].map(toOwnerSlot)).toEqual(["me", "partner", "joint"]);
  expect(toOwnerSlot(null)).toBe("me");
  expect(toOwnerSlot("zz")).toBe("partner");
});

test("the Accounts grouping line names the partner's group only where it is used while Partner is off", async () => {
  const { ownerGroupingWords } = await import("../../src/domain/household");
  const h = { youName: "Alex", partnerName: "Sam" };
  expect(ownerGroupingWords(h, true, ["me"])).toBe("Grouped by owner: you, shared, then Sam.");
  expect(ownerGroupingWords(null, true, ["me"])).toBe("Grouped by owner: you, then shared.");
  expect(ownerGroupingWords(h, false, ["me", "me"])).toBeNull();
  expect(ownerGroupingWords(h, false, ["me", "joint"])).toBe("Grouped by owner: you, then shared.");
  expect(ownerGroupingWords(h, false, ["partner", "me"])).toBe("Grouped by owner: you, then Sam.");
  expect(ownerGroupingWords(h, false, ["partner", "joint", "me"])).toBe("Grouped by owner: you, shared, then Sam.");
});

test("with Partner off, the hidden include switch is named only when it leaves real accounts out", async () => {
  const { hiddenPartnerInclusionWords } = await import("../../src/domain/household");
  expect(hiddenPartnerInclusionWords("Sam", false, ["me", "partner"])).toBe("Sam's own accounts are left out of spending, the budget and Drawable, as saved.");
  expect(hiddenPartnerInclusionWords("Sam", true, ["me", "partner"])).toBeNull();
  expect(hiddenPartnerInclusionWords("Sam", false, ["me", "joint"])).toBeNull();
  expect(hiddenPartnerInclusionWords(null, false, ["partner"])).toBeNull();
});
