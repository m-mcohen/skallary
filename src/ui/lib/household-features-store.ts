import { householdExtras, STANDARD_HOUSEHOLD_FEATURES } from "../../domain/household-features";
import { getHouseholdFeaturesUI, setHouseholdFeaturesUI } from "./db-layout";
import { createLayoutStore } from "./layout-store";
import { usePageLayout } from "./page-layout-store";
const store = createLayoutStore({ standard: STANDARD_HOUSEHOLD_FEATURES, read: getHouseholdFeaturesUI, write: setHouseholdFeaturesUI });
export const useHouseholdFeatures = store.use;
export const saveHouseholdFeatures = store.save;
export const refreshHouseholdFeatures = store.refresh;
export const configureHouseholdFeaturesStore = store.reset;
export function useHouseholdExtras() { return householdExtras(useHouseholdFeatures(), usePageLayout()); }
