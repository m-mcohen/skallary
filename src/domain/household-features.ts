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
  partner: "Partner", charityPot: "Charity pot", holidays: "Holidays", yearlyBills: "Yearly bills",
  goals: "Goals and wish list", whatif: "What-ifs", taxEstimate: "Tax estimate",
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
  const bad = "Choose on or off for each of the five household features.";
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad;
  const keys = Object.keys(STANDARD_HOUSEHOLD_FEATURES);
  if (Object.keys(raw).length !== keys.length || keys.some((key) => typeof (raw as Record<string, unknown>)[key] !== "boolean")) return bad;
  return { ...(raw as HouseholdFeatures) };
}
export function householdExtras(features: HouseholdFeatures, layout: PageLayout): HouseholdExtras {
  return { ...features, goals: !layout.hidden.includes("goals"), whatif: !layout.hidden.includes("whatif") };
}
