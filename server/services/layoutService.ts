// server/services/layoutService.ts -- the household's saved layout choices (pages, and later the
// Dashboard cards). Small JSON values in the existing app_settings table; no migration.
// Reads repair themselves (a stored value that is broken reads as the standard layout); a save
// is checked first and writes nothing when it is refused.
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import {
  PAGE_LAYOUT_KEY, cleanPageLayout, pageLayoutFromSetting, type PageLayout,
} from "../../src/domain/page-layout.js";
import {
  DASHBOARD_LAYOUT_KEY, cleanDashboardLayout, dashboardLayoutFromSetting, type DashboardLayout,
} from "../../src/domain/dashboard-layout.js";

export function getPageLayout(): PageLayout {
  return pageLayoutFromSetting(sqliteFinanceRepository().getSetting(PAGE_LAYOUT_KEY));
}

/** Saves a checked layout. Throws the plain message, and writes nothing, when the value is refused. */
export function setPageLayout(raw: unknown): void {
  const clean = cleanPageLayout(raw);
  if (typeof clean === "string") throw new Error(clean);
  sqliteFinanceRepository().setSetting(PAGE_LAYOUT_KEY, JSON.stringify(clean));
}

export function getDashboardLayout(): DashboardLayout {
  return dashboardLayoutFromSetting(sqliteFinanceRepository().getSetting(DASHBOARD_LAYOUT_KEY));
}

/** Saves a checked Dashboard layout. Throws the plain message, and writes nothing, when it is refused. */
export function setDashboardLayout(raw: unknown): void {
  const clean = cleanDashboardLayout(raw);
  if (typeof clean === "string") throw new Error(clean);
  sqliteFinanceRepository().setSetting(DASHBOARD_LAYOUT_KEY, JSON.stringify(clean));
}
