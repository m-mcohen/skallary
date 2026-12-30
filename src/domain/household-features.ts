import type { PageLayout } from "./page-layout";

export const HOUSEHOLD_FEATURES_KEY = "household_features";
export interface HouseholdFeatures {
  partner: boolean;
  charityPot: boolean;
  holidays: boolean;
  yearlyBills: boolean;
  taxEstimate: boolean;
}
export type ExtraId = keyof HouseholdFeatures | "goals" | "whatif";
export interface HouseholdExtras extends HouseholdFeatures { goals: boolean; whatif: boolean }
export const STANDARD_HOUSEHOLD_FEATURES: HouseholdFeatures = {
  partner: true, charityPot: true, holidays: true, yearlyBills: true, taxEstimate: true,
};
export const EXTRA_LABELS: Record<ExtraId, string> = {
  partner: "Partner", charityPot: "Set-aside pot", holidays: "Holidays", yearlyBills: "Yearly bills",
  goals: "Goals and wish list", whatif: "What-ifs", taxEstimate: "Tax estimate",
};
/**
 * The extras' names as skl prints and matches them. The screens call the charityPot extra
 * "Set-aside pot"; skl keeps its earlier name, "Charity pot", because scripts may read skl's output,
 * and skl features on|off accepts either name.
 */
export const EXTRA_COMMAND_NAMES: Record<ExtraId, string> = { ...EXTRA_LABELS, charityPot: "Charity pot" };
// One line under each switch, in the setup step and in Settings, Pages and layout.
export const EXTRA_DESCRIPTIONS: Record<ExtraId, string> = {
  partner: "Track a partner's accounts and pay alongside yours.",
  charityPot: "Set aside money for one purpose, such as charity or a health savings account (HSA), and see what is owed against what was paid.",
  holidays: "Add an occasional extra to a budget line in a holiday's month, using US holidays or your own calendar.",
  yearlyBills: "Plan bills that come once a year, like insurance or property tax.",
  goals: "Save toward goals and keep a list of things you want.",
  whatif: "Try changes, like a new job or a move, without touching your real budget.",
  taxEstimate: "Work out taxes from your yearly salary. Off: you enter your take-home pay instead.",
};
export function householdFeaturesFromSetting(raw: string | null): HouseholdFeatures {
  let value: unknown;
  try { value = JSON.parse(raw ?? "{}"); } catch { value = {}; }
  const result = { ...STANDARD_HOUSEHOLD_FEATURES };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const key of Object.keys(result) as (keyof HouseholdFeatures)[]) {
      const field = (value as Record<string, unknown>)[key];
      if (typeof field === "boolean") result[key] = field;
    }
  }
  return result;
}
export function cleanHouseholdFeatures(raw: unknown): HouseholdFeatures | string {
  const bad = "Choose on or off for each feature.";
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad;
  const keys = Object.keys(STANDARD_HOUSEHOLD_FEATURES);
  if (Object.keys(raw).length !== keys.length || keys.some((key) => typeof (raw as Record<string, unknown>)[key] !== "boolean")) return bad;
  return { ...(raw as HouseholdFeatures) };
}
export function householdExtras(features: HouseholdFeatures, layout: PageLayout): HouseholdExtras {
  return { ...features, goals: !layout.hidden.includes("goals"), whatif: !layout.hidden.includes("whatif") };
}
