// tests/help/switched-off-help.test.ts -- the note on a help article whose steps name controls a switched-off extra hides.
import { expect, test } from "vitest";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { switchedOffHelpNote } from "../../src/help/switched-off";
import { HELP_SCREENS } from "../../src/help";

test("with every extra on, no article has a note", () => {
  for (const s of HELP_SCREENS) expect(switchedOffHelpNote(s.key, ON)).toBeNull();
});
test("Tax estimate off: the salary, forecast and what-if articles say so and how to turn it back on", () => {
  for (const key of ["settings.salary", "forecast", "whatif"]) {
    const note = switchedOffHelpNote(key, { ...ON, taxEstimate: false });
    expect(note).toMatch(/^Tax estimate is switched off/);
    expect(note).toContain("turn Tax estimate on in Settings, Pages and layout");
  }
  expect(switchedOffHelpNote("budget.month", { ...ON, taxEstimate: false })).toBeNull();
});
test("Holidays off: the yearly bills article says so", () => {
  expect(switchedOffHelpNote("recurring.yearly", { ...ON, holidays: false })).toMatch(/^Holidays is switched off/);
});
test("every article named exists", () => {
  for (const key of ["settings.salary", "forecast", "whatif", "recurring.yearly"]) expect(HELP_SCREENS.some((s) => s.key === key)).toBe(true);
});
