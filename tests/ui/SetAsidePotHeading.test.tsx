// @vitest-environment jsdom
// tests/ui/SetAsidePotHeading.test.tsx -- the set-aside pot's name in what people read: the heading
// over the Charity and HSA cards, the setup step's title and line, and the extra's switch label.
import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import SetAsidePotHeading from "../../src/ui/SetAsidePotHeading";
import { EXTRA_DESCRIPTIONS, EXTRA_LABELS } from "../../src/domain/household-features";
import { SETUP_REGISTRY } from "../../src/ui/setup/steps";

afterEach(() => cleanup());

test("Settings, Salary heads the two cards Set-aside pot and names both kinds", () => {
  render(<SetAsidePotHeading />);
  expect(screen.getByRole("heading", { name: "Set-aside pot" })).toBeTruthy();
  expect(screen.getByText(/Set aside money for one purpose, such as charity or a health savings account \(HSA\)\./)).toBeTruthy();
});

test("the extra and the setup step are called Set-aside pot; the stored names stay", () => {
  expect(EXTRA_LABELS.charityPot).toBe("Set-aside pot");
  expect(EXTRA_DESCRIPTIONS.charityPot).toContain("health savings account (HSA)");
  const step = SETUP_REGISTRY.find((s) => s.id === "charity");
  expect(step?.title).toBe("Set-aside pot");
});

test("no em dash and no maaser in the new words", () => {
  for (const words of [EXTRA_LABELS.charityPot, EXTRA_DESCRIPTIONS.charityPot]) expect(words).not.toMatch(/\u2014|maaser/i);
});
