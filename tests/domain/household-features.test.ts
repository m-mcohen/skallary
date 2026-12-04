import { expect, test } from "vitest";
import { cleanHouseholdFeatures, householdExtras, householdFeaturesFromSetting, STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { activeSetupStepIds, stillToSetUp } from "../../src/domain/setup-progress";
import { selectStarterFeatures } from "../../src/domain/starter-feature-selection";

test("missing choices enable extras and repair preserves each valid false", () => {
  for (const raw of [null, "[", "{}", "[]"]) expect(householdFeaturesFromSetting(raw)).toEqual(ON);
  expect(householdFeaturesFromSetting('{"partner":false,"taxEstimate":"no","obsolete":false}')).toEqual({ ...ON, partner: false });
});
test("strict saves require exactly five booleans", () => {
  expect(cleanHouseholdFeatures(ON)).toEqual(ON);
  for (const raw of [{}, { ...ON, yearlyBills: "false" }, { ...ON, goals: true }, null]) expect(typeof cleanHouseholdFeatures(raw)).toBe("string");
});
test("whole screen extras read existing page choices", () => {
  expect(householdExtras(ON, { hidden: ["goals", "whatif"], order: {} })).toEqual({ ...ON, goals: false, whatif: false });
});
test("active setup omits disabled steps and finished households never acquire Features", () => {
  const extras = { ...ON, goals: true, whatif: true, charityPot: false, taxEstimate: false, holidays: false };
  const ids = activeSetupStepIds(extras);
  expect(ids).toEqual(["features", "household", "pay", "banks", "accounts", "filing"]);
  expect(activeSetupStepIds(extras, { finishedAt: "2026-10-15T12:00:00.000Z" })).not.toContain("features");
  const p = { charity: "skipped" as const, finishedAt: "2026-10-15T12:00:00.000Z" };
  expect(stillToSetUp(p, ids)).not.toContain("features");
  expect(stillToSetUp(p, ids)).not.toContain("charity");
  expect(stillToSetUp(p, activeSetupStepIds({ ...extras, charityPot: true }, p))).toContain("charity");
  expect(p.charity).toBe("skipped");
});
test("automatic Charity selection filters rules together and preserves existing households", () => {
  const categories = ["Charity", "Groceries"];
  const rules = [{ id: "helping", name: "Helping Hands", match: "helping", planningCategory: "Charity", skips: "helping shop" }];
  const context = { setupFinished: false, charityPot: false, hasCharity: false };
  expect(selectStarterFeatures(categories, rules, context)).toEqual({ categories: ["Groceries"], rules: [] });
  for (const override of [{ setupFinished: true }, { charityPot: true }, { hasCharity: true }]) {
    expect(selectStarterFeatures(categories, rules, { ...context, ...override })).toEqual({ categories, rules });
  }
});
