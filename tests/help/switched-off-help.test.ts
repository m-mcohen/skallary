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
test("Charity pot off: the salary article says the Charity card is hidden and how to bring it back", () => {
  const note = switchedOffHelpNote("settings.salary", { ...ON, charityPot: false });
  expect(note).toMatch(/^Set-aside pot is switched off/);
  expect(note).toContain("The Charity and HSA cards, where the pots are set, are not shown in Settings, Salary.");
  expect(note).toContain("turn Set-aside pot on in Settings, Pages and layout");
  expect(note).not.toContain("Monthly take-home pay");
  expect(switchedOffHelpNote("forecast", { ...ON, charityPot: false })).toBeNull();
});
test("Partner off: the household article says the partner's name box is hidden and how to bring it back", () => {
  const note = switchedOffHelpNote("settings.household", { ...ON, partner: false });
  expect(note).toMatch(/^Partner is switched off/);
  expect(note).toContain("the box for a partner's name is not shown");
  expect(note).toContain("turn Partner on in Settings, Pages and layout");
});
test("the salary article names both extras when both are off", () => {
  const note = switchedOffHelpNote("settings.salary", { ...ON, taxEstimate: false, charityPot: false });
  expect(note).toMatch(/^Tax estimate and Set-aside pot are switched off/);
  expect(note).toContain("Monthly take-home pay");
  expect(note).toContain("The Charity and HSA cards");
});
test("every article named exists", () => {
  for (const key of ["settings.salary", "settings.household", "forecast", "whatif", "recurring.yearly"]) expect(HELP_SCREENS.some((s) => s.key === key)).toBe(true);
});

test("Tax estimate off with a yearly salary saved: the note says Salary shows a note, not a take-home box", () => {
  for (const key of ["settings.salary", "forecast"]) {
    const note = switchedOffHelpNote(key, { ...ON, taxEstimate: false }, { yearlySalarySaved: true });
    expect(note).toContain("Your saved yearly salary, taxes and benefits still count. Settings, Salary shows a note saying so, with no boxes to change them.");
    expect(note).not.toContain("Monthly take-home pay");
  }
  expect(switchedOffHelpNote("settings.salary", { ...ON, taxEstimate: false }, { yearlySalarySaved: false })).toContain("Monthly take-home pay");
  expect(switchedOffHelpNote("settings.salary", { ...ON, taxEstimate: false })).toContain("Monthly take-home pay");
});

test("Charity pot off: the salary article leaves out its charity sentences, and every one it removes is really there", async () => {
  const { articleForFeatures, articleTerms } = await import("../../src/help/switched-off");
  const salary = HELP_SCREENS.find((s) => s.key === "settings.salary")!;
  const words = (features: typeof ON) => {
    const a = articleForFeatures(salary, features);
    return [a.purpose, ...(a.howTo ?? []).flatMap((h) => h.steps), ...(a.limits ?? []), ...articleTerms(a, features).map((t) => t.definition)].join("\n");
  };
  expect(words(ON)).toMatch(/charit/i);
  const off = words({ ...ON, charityPot: false });
  expect(off).not.toMatch(/charit/i);
  expect(off).toContain("and press Save. Salary needed and Take-home needed");
  expect(off).toContain("Monthly pay into the bank and a monthly additional amount have no tax worked on them.");
  expect(articleForFeatures(salary, ON)).toEqual(salary);
});

test("every sentence an extra leaves out is really in its article", async () => {
  const { OFF_WORDS_FOR_TESTS } = await import("../../src/help/switched-off");
  const { findTerm } = await import("../../src/help/glossary");
  for (const [key, byExtra] of Object.entries(OFF_WORDS_FOR_TESTS)) {
    const s = HELP_SCREENS.find((x) => x.key === key)!;
    const all = [s.purpose, ...(s.howTo ?? []).flatMap((h) => h.steps), ...(s.limits ?? []), ...s.termIds.map((id) => findTerm(id)?.definition ?? "")].join("\n");
    for (const pairs of Object.values(byExtra)) for (const [from] of pairs!) expect(all, key).toContain(from);
  }
});

test("Partner off: the household, accounts, salary and forecast articles leave out partner wording", async () => {
  const { articleForFeatures, articleTerms } = await import("../../src/help/switched-off");
  const { rememberHouseholdForHelp } = await import("../../src/help/household-words");
  rememberHouseholdForHelp({ youName: "Alex", partnerName: "Sam" });
  const words = (key: string, features: typeof ON) => {
    const a = articleForFeatures(HELP_SCREENS.find((s) => s.key === key)!, features);
    return [a.purpose, ...(a.howTo ?? []).flatMap((h) => h.steps), ...(a.limits ?? []), ...articleTerms(a, features).map((t) => t.definition)].join("\n");
  };
  const off = { ...ON, partner: false };
  expect(words("settings.household", ON)).toMatch(/partner|Sam/);
  expect(words("settings.household", off)).not.toMatch(/partner|Sam/);
  expect(words("settings.household", off)).toContain("Change the account owner's name here, and pick up any step");
  expect(words("settings.household", off)).toContain("Change the name and press Save.");
  expect(words("settings.household", off)).toContain("A tag you set on each account: yours or shared.");
  // The Owner term on Accounts loses its partner words; a limit about partner accounts that are
  // left out stays, since those accounts and that choice are kept and still count.
  const accounts = articleForFeatures(HELP_SCREENS.find((s) => s.key === "settings.accounts")!, off);
  expect(articleTerms(accounts, off).find((t) => t.id === "owner")!.definition).toBe("A tag you set on each account: yours or shared.");
  for (const key of ["settings.salary", "forecast"]) {
    expect(words(key, ON)).toContain("for each of you");
    expect(words(key, off)).not.toContain("each of you");
    expect(words(key, off)).toContain("Social Security and Medicare on each salary");
  }
  rememberHouseholdForHelp(null);
});

test("the Starter packs article says where new rules and categories show up", () => {
  const packs = HELP_SCREENS.find((s) => s.key === "settings.packs")!;
  expect(packs.limits).toContain("New store rules are listed under Settings, Bank connection, and a new category shows in Settings, Mappings once a purchase is filed under it.");
});
