// tests/domain/household.test.ts
import { expect, test } from "vitest";
import { toOwnerSlot } from "../../src/domain/household";

test("an owner code outside the three slots reads as the partner slot", () => {
  expect(["me", "partner", "joint"].map(toOwnerSlot)).toEqual(["me", "partner", "joint"]);
  expect(toOwnerSlot(null)).toBe("me");
  expect(toOwnerSlot("zz")).toBe("partner");
});

test("with Partner off, the hidden include switch is named only when it leaves real accounts out", async () => {
  const { hiddenPartnerInclusionWords } = await import("../../src/domain/household");
  expect(hiddenPartnerInclusionWords("Sam", false, ["me", "partner"])).toBe("Sam's own accounts are left out of spending, the budget and Drawable, as saved.");
  expect(hiddenPartnerInclusionWords("Sam", true, ["me", "partner"])).toBeNull();
  expect(hiddenPartnerInclusionWords("Sam", false, ["me", "joint"])).toBeNull();
  expect(hiddenPartnerInclusionWords(null, false, ["partner"])).toBeNull();
});
