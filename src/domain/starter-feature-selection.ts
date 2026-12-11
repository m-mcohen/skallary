import type { StarterRule } from "./starter-set";
export interface StarterFeatureContext { charityPot: boolean }
/** With the charity pot off, no pack or starter path adds Charity; Charity data already saved is left as it is. */
export const omitAutomaticCharity = (c: StarterFeatureContext): boolean => !c.charityPot;
export function selectStarterFeatures(categories: readonly string[], rules: readonly StarterRule[], context: StarterFeatureContext): { categories: string[]; rules: StarterRule[] } {
  const omit = omitAutomaticCharity(context);
  const charity = (name: string) => name.trim().toLowerCase() === "charity";
  return { categories: categories.filter((name) => !omit || !charity(name)), rules: rules.filter((r) => !omit || !charity(r.planningCategory)) };
}
