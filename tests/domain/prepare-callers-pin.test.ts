// tests/domain/prepare-callers-pin.test.ts
//
// What the prepare functions return today, for the four ways callers call them, on invented rows.
// Written before the HSA pass went in; with no HSA the snapshots must never move.
import { expect, test } from "vitest";
import { prepareForRollup, prepareTransactions } from "../../src/domain/pipeline";
import { applyRules } from "../../src/domain/rules";
import { matchTransfers } from "../../src/domain/transfers";
import { NO_HEALTH_POT } from "../../src/domain/pots/health-pot";
import { pinAccounts, pinAdjustments, pinMapping, pinRows, pinRules } from "./prepare-pin-fixture";

test("prepareTransactions with accounts and mapping (the screens, the server, the file-based commands)", () => {
  expect(prepareTransactions(pinRows(), { rules: pinRules, adjustments: pinAdjustments, accounts: pinAccounts, mapping: pinMapping, health: NO_HEALTH_POT })).toMatchSnapshot();
});

test("prepareTransactions with mapping only (the two repeating-charge screens)", () => {
  expect(prepareTransactions(pinRows(), { rules: pinRules, adjustments: pinAdjustments, mapping: pinMapping, health: NO_HEALTH_POT })).toMatchSnapshot();
});

test("prepareTransactions with accounts only (the saved snapshot)", () => {
  expect(prepareTransactions(pinRows(), { rules: pinRules, adjustments: pinAdjustments, accounts: pinAccounts, health: NO_HEALTH_POT })).toMatchSnapshot();
});

test("prepareForRollup on rows the server already ran through the rules and the matcher", () => {
  const sent = matchTransfers(applyRules(pinRows(), pinRules));
  expect(prepareForRollup(sent, pinAdjustments, pinAccounts, pinMapping, NO_HEALTH_POT)).toMatchSnapshot();
});
