import type { StarterRule } from "./starter-set";
export interface StarterFeatureContext { setupFinished: boolean; charityPot: boolean; hasCharity: boolean }
export const omitAutomaticCharity = (c: StarterFeatureContext): boolean => !c.setupFinished && !c.charityPot && !c.hasCharity;
export function selectStarterFeatures(categories: readonly string[], rules: readonly StarterRule[], context: StarterFeatureContext): { categories: string[]; rules: StarterRule[] } {
  const omit = omitAutomaticCharity(context);
  const charity = (name: string) => name.trim().toLowerCase() === "charity";
  return { categories: categories.filter((name) => !omit || !charity(name)), rules: rules.filter((r) => !omit || !charity(r.planningCategory)) };
}
