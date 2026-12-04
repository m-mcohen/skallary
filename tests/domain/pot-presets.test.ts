// tests/domain/pot-presets.test.ts -- the giving presets and the name suggestions for the charity pot.
import { expect, test } from "vitest";
import { GIVING_PRESETS, POT_NAME_SUGGESTIONS } from "../../src/domain/pot-presets";

test("the four presets, in order, each filling only the kind and the percent", () => {
  expect(GIVING_PRESETS.map((p) => p.id)).toEqual(["tenth", "own-percent", "monthly", "yearly"]);
  expect(GIVING_PRESETS.map((p) => [p.label, p.kind, p.percentText])).toEqual([
    ["A tenth of pay", "percent", "10"],
    ["My own percent", "percent", ""],
    ["A set amount a month", "monthly", null],
    ["A set amount a year", "yearly", null],
  ]);
});

test("the four name suggestions, in order", () => {
  expect([...POT_NAME_SUGGESTIONS]).toEqual(["Charity", "Giving", "Tithe", "Maaser"]);
});

// Zakat is worked out on wealth, not pay, so offering it as a share of pay would be wrong.
test("no preset mentions zakat", () => {
  expect(JSON.stringify(GIVING_PRESETS)).not.toMatch(/zakat/i);
});
