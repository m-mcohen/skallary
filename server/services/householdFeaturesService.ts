import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import { HOUSEHOLD_FEATURES_KEY, cleanHouseholdFeatures, householdFeaturesFromSetting } from "../../src/domain/household-features.js";
export function getHouseholdFeatures() {
  return householdFeaturesFromSetting(sqliteFinanceRepository().getSetting(HOUSEHOLD_FEATURES_KEY));
}
export function setHouseholdFeatures(raw: unknown): void {
  const clean = cleanHouseholdFeatures(raw);
  if (typeof clean === "string") throw new Error(clean);
  sqliteFinanceRepository().setSetting(HOUSEHOLD_FEATURES_KEY, JSON.stringify(clean));
}
