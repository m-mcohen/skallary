// src/help/switched-off.ts -- a note at the top of a help article whose steps name controls that a
// switched-off extra hides. The article's own words describe the screen with every extra on; the
// note says which controls are missing and how to get them back. Sentences about an extra that is
// switched off are left out of the article (articleForFeatures), as its screen leaves them out.
import { EXTRA_LABELS, type HouseholdFeatures } from "../domain/household-features";
import { findTerm, termShown } from "./glossary";
import { partners } from "./household-words";
import type { HelpScreen, HelpTerm } from "./types";
import { HSA_SALARY_LIMITS, HSA_SALARY_STEPS } from "./screens/short";

/** The extras whose controls each article's steps name. */
const ARTICLE_EXTRAS: Record<string, readonly (keyof HouseholdFeatures)[]> = {
  "settings.salary": ["taxEstimate", "charityPot"],
  "settings.household": ["partner"],
  forecast: ["taxEstimate"],
  whatif: ["taxEstimate"],
  "recurring.yearly": ["holidays"],
};

/** What the screen shows instead, where that is worth saying, by article and then by extra. */
const INSTEAD: Record<string, Partial<Record<keyof HouseholdFeatures, string>>> = {
  "settings.salary": {
    taxEstimate: "Settings, Salary shows one box, Monthly take-home pay, instead of the yearly salary, paycheck, benefit and tax controls.",
    charityPot: "The Charity and HSA cards, where the pots are set, are not shown in Settings, Salary.",
  },
  "settings.household": { partner: "Settings, Household shows only the account owner's name; the box for a partner's name is not shown." },
  forecast: { taxEstimate: "Settings, Salary shows one box, Monthly take-home pay, instead of a yearly salary." },
};

/**
 * With Tax estimate off and a yearly salary already saved, Settings, Salary shows a note instead of
 * the take-home box (src/ui/setup/MonthlyTakeHomeForm.tsx), so the help says that instead.
 */
const SAVED_YEARLY_INSTEAD = "Your saved yearly salary, taxes and benefits still count. Settings, Salary shows a note saying so, with no boxes to change them.";

/** What the help knows about the saved pay, when it matters to a note. */
export interface HelpPayContext { yearlySalarySaved?: boolean }

/** The note for this article with these choices, or null when every extra it names is on. */
export function switchedOffHelpNote(key: string, features: HouseholdFeatures, pay: HelpPayContext = {}): string | null {
  const off = (ARTICLE_EXTRAS[key] ?? []).filter((id) => !features[id]);
  if (off.length === 0) return null;
  const names = off.map((id) => EXTRA_LABELS[id]).join(" and ");
  const insteadOf = (id: keyof HouseholdFeatures) =>
    id === "taxEstimate" && pay.yearlySalarySaved && INSTEAD[key]?.[id] ? SAVED_YEARLY_INSTEAD : INSTEAD[key]?.[id];
  const instead = off.map(insteadOf).filter(Boolean).map((t) => ` ${t}`).join("");
  const verb = off.length > 1 ? "are" : "is";
  return `${names} ${verb} switched off, so some controls this article describes are not shown.${instead} What you saved still counts. To use them, turn ${names} on in Settings, Pages and layout.`;
}

/**
 * Words an article leaves out while an extra is off, as [what is written, what it reads instead].
 * Each is checked against the article by the tests, so a change to the article's words cannot
 * quietly leave a sentence about a switched-off extra behind.
 */
/** The Owner term's partner words, read when shown, since they name the partner. */
const ownerPartnerWords = (): [string, string][] => [
  [`yours, shared, or ${partners()} when you have a partner.`, "yours or shared."],
  [` ${partners(true)} own accounts drop out of every calculation while the switch to include them, under Settings, Accounts, is off.`, ""],
];
const EACH_SALARY: [string, string] = ["Social Security and Medicare for each of you", "Social Security and Medicare on each salary"];

const OFF_WORDS: Record<string, Partial<Record<keyof HouseholdFeatures, [string, string][]>>> = {
  "settings.household": {
    get partner(): [string, string][] {
      return [
        ["Change the account owner's name or the partner's here, and", "Change the account owner's name here, and"],
        ["Change a name and press Save. Leave the partner's name blank if there is no partner.", "Change the name and press Save."],
        ...ownerPartnerWords(),
      ];
    },
  },
  "settings.accounts": { get partner() { return ownerPartnerWords(); } },
  forecast: { partner: [EACH_SALARY] },
  "settings.salary": {
    partner: [EACH_SALARY],
    charityPot: [
      ["; the charity pot is set on the Charity card below it, and an account for the pot is optional", ""],
      ["have no tax and no charity share worked on them.", "have no tax worked on them."],
      [", any charity pot share on the combined pay into the bank", ""],
      [", your benefits once, and any charity share of pay on the combined pay into the bank. A monthly amount is counted as it is, with no tax worked on it and no charity share.", " and your benefits once. A monthly amount is counted as it is, with no tax worked on it."],
      // The HSA's card is inside the charity pot's, so it is hidden with it.
      ...[...HSA_SALARY_STEPS, ...HSA_SALARY_LIMITS].map((s): [string, string] => [s, ""]),
    ],
  },
};

function offPairs(key: string, features: HouseholdFeatures): [string, string][] {
  const byExtra = OFF_WORDS[key] ?? {};
  return (Object.keys(byExtra) as (keyof HouseholdFeatures)[]).filter((id) => !features[id]).flatMap((id) => byExtra[id] ?? []);
}

const rewrite = (text: string, pairs: [string, string][]) => pairs.reduce((t, [from, to]) => t.split(from).join(to), text);

/** The article as it reads with these choices: sentences about a switched-off extra are left out. */
export function articleForFeatures(screen: HelpScreen, features: HouseholdFeatures): HelpScreen {
  const pairs = offPairs(screen.key, features);
  if (pairs.length === 0) return screen;
  const r = (t: string) => rewrite(t, pairs);
  return {
    ...screen,
    purpose: r(screen.purpose),
    ...(screen.answers !== undefined ? { answers: r(screen.answers) } : {}),
    ...(screen.numbers ? { numbers: screen.numbers.map((n) => ({ ...n, meaning: r(n.meaning), how: r(n.how) })) } : {}),
    // A step or limit rewritten to nothing is left out, and so is a how-to left with no steps.
    ...(screen.howTo ? { howTo: screen.howTo.map((h) => ({ ...h, steps: h.steps.map(r).filter((s) => s !== "") })).filter((h) => h.steps.length > 0) } : {}),
    ...(screen.dataFrom !== undefined ? { dataFrom: r(screen.dataFrom) } : {}),
    ...(screen.limits ? { limits: screen.limits.map(r).filter((l) => l !== "") } : {}),
  };
}

/** The article's key terms as it shows them, with the same sentences left out. */
export function articleTerms(screen: HelpScreen, features: HouseholdFeatures): HelpTerm[] {
  const pairs = offPairs(screen.key, features);
  return screen.termIds.filter(termShown).map((id) => findTerm(id)).filter((t): t is HelpTerm => t !== undefined)
    .map((t) => (pairs.length ? { id: t.id, term: t.term, definition: rewrite(t.definition, pairs) } : t));
}

/** Every [what is written] in OFF_WORDS, by article, for the tests. */
export const OFF_WORDS_FOR_TESTS = OFF_WORDS;
