// src/help/switched-off.ts -- a note at the top of a help article whose steps name controls that a
// switched-off extra hides. The article's own words stay as they are (they describe the screen with
// every extra on); the note says which controls are missing and how to get them back.
import { EXTRA_LABELS, type HouseholdFeatures } from "../domain/household-features";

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
    charityPot: "The Charity card, where the pot is set, is not shown in Settings, Salary.",
  },
  "settings.household": { partner: "Settings, Household shows only your name; the box for a partner's name is not shown." },
  forecast: { taxEstimate: "Settings, Salary shows one box, Monthly take-home pay, instead of a yearly salary." },
};

/** The note for this article with these choices, or null when every extra it names is on. */
export function switchedOffHelpNote(key: string, features: HouseholdFeatures): string | null {
  const off = (ARTICLE_EXTRAS[key] ?? []).filter((id) => !features[id]);
  if (off.length === 0) return null;
  const names = off.map((id) => EXTRA_LABELS[id]).join(" and ");
  const instead = off.map((id) => INSTEAD[key]?.[id]).filter(Boolean).map((t) => ` ${t}`).join("");
  const verb = off.length > 1 ? "are" : "is";
  return `${names} ${verb} switched off, so some controls this article describes are not shown.${instead} What you saved still counts. To use them, turn ${names} on in Settings, Pages and layout.`;
}
