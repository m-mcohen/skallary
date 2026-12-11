// src/ui/lib/db-layout.ts -- client calls for the household's layout choices
// (server/api/householdChoiceRoutes.ts). Same helpers as db-setup.ts.
import { api } from "./db";
import type { HouseholdFeatures } from "../../domain/household-features";
export const getHouseholdFeaturesUI = () => api<HouseholdFeatures>("/settings/household-features");
export const setHouseholdFeaturesUI = (next: HouseholdFeatures) => api<HouseholdFeatures>("/settings/household-features", { method: "PUT", body: JSON.stringify(next) });
import type { PageLayout } from "../../domain/page-layout";
import type { FirstStepsView } from "../../domain/first-steps";
import type { StarterFiling } from "../../domain/setup-progress";
import type { PackAdditions, StarterPack } from "../../domain/starter-pack";
import type { DashboardLayout } from "../../domain/dashboard-layout";

export async function getPageLayoutUI(): Promise<PageLayout> {
  return api<PageLayout>("/settings/page-layout");
}

export async function setPageLayoutUI(l: PageLayout): Promise<PageLayout> {
  return api<PageLayout>("/settings/page-layout", { method: "PUT", body: JSON.stringify(l) });
}

export async function getDashboardLayoutUI(): Promise<DashboardLayout> {
  return api<DashboardLayout>("/settings/dashboard-layout");
}

export async function setDashboardLayoutUI(l: DashboardLayout): Promise<DashboardLayout> {
  return api<DashboardLayout>("/settings/dashboard-layout", { method: "PUT", body: JSON.stringify(l) });
}

export async function getFirstStepsUI(): Promise<FirstStepsView> {
  return api<FirstStepsView>("/first-steps");
}

/** Saves the household's choice (`enabled`, `dismissed`) and returns the steps as they now read. */
export async function setFirstStepsUI(change: { enabled?: boolean; dismissed?: boolean }): Promise<FirstStepsView> {
  return api<FirstStepsView>("/settings/first-steps", { method: "PUT", body: JSON.stringify(change) });
}

/** A first run of the interview: switch the first steps card on. */
export async function beginFirstStepsUI(): Promise<void> {
  await api<void>("/first-steps/begin", { method: "POST" });
}

/** The person opened Settings, Pages and layout. */
export async function markLayoutOpenedUI(): Promise<void> {
  await api<void>("/first-steps/layout-opened", { method: "POST" });
}

/** What the server says about one starter pack (the server's PackSummary). */
export interface PackSummaryUI {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  categoryCount: number;
  ruleCount: number;
  problem: string | null;
}

export interface PackOutcomeUI extends Partial<PackAdditions> {
  categoriesAdded: number;
  rulesAdded: number;
  groups: "saved" | "kept" | "standard";
  note: string | null;
}

export async function listPacksUI(): Promise<PackSummaryUI[]> {
  return api<PackSummaryUI[]>("/packs");
}

export async function getPackUI(id: string, forSetup = false): Promise<StarterPack> {
  return api<StarterPack>(`/packs/${encodeURIComponent(id)}${forSetup ? "?forSetup=1" : ""}`);
}

/** What applying the pack this way would add, by name. Changes nothing. */
export async function previewPackUI(id: string, choice: StarterFiling, ruleIds?: string[]): Promise<PackOutcomeUI> {
  const q = new URLSearchParams({ choice });
  if (ruleIds && ruleIds.length) q.set("ruleIds", ruleIds.join(","));
  return api<PackOutcomeUI>(`/packs/${encodeURIComponent(id)}/preview?${q}`);
}

/** Adds the pack's categories, and its rules as the choice says. Safe to repeat. */
export async function applyPackUI(id: string, choice: StarterFiling, ruleIds?: string[]): Promise<PackOutcomeUI> {
  return api<PackOutcomeUI>(`/packs/${encodeURIComponent(id)}/apply`, { method: "POST", body: JSON.stringify({ choice, ruleIds }) });
}
