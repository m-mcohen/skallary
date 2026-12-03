// src/ui/lib/db-layout.ts -- client calls for the household's layout choices
// (server/api/householdChoiceRoutes.ts). Same helpers as db-setup.ts.
import { api } from "./db";
import type { PageLayout } from "../../domain/page-layout";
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
