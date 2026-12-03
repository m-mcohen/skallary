// src/ui/lib/db-layout.ts -- client calls for the household's layout choices
// (server/api/householdChoiceRoutes.ts). Same helpers as db-setup.ts.
import { api } from "./db";
import type { PageLayout } from "../../domain/page-layout";
import type { FirstStepsView } from "../../domain/first-steps";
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
