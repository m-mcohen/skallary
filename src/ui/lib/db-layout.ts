// src/ui/lib/db-layout.ts -- client calls for the household's layout choices
// (server/api/householdChoiceRoutes.ts). Same helpers as db-setup.ts.
import { api } from "./db";
import type { PageLayout } from "../../domain/page-layout";

export async function getPageLayoutUI(): Promise<PageLayout> {
  return api<PageLayout>("/settings/page-layout");
}

export async function setPageLayoutUI(l: PageLayout): Promise<PageLayout> {
  return api<PageLayout>("/settings/page-layout", { method: "PUT", body: JSON.stringify(l) });
}
