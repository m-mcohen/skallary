// src/ui/lib/dashboard-layout-store.ts
//
// The saved Dashboard layout: the Dashboard and its Customize view both read it.
// Built by createLayoutStore (src/ui/lib/layout-store.ts), which owns the window-focus refresh and the
// rules for saves that overlap.
import { STANDARD_DASHBOARD_LAYOUT, type DashboardLayout } from "../../domain/dashboard-layout";
import { getDashboardLayoutUI, setDashboardLayoutUI } from "./db-layout";
import { createLayoutStore } from "./layout-store";

const store = createLayoutStore<DashboardLayout>({ standard: STANDARD_DASHBOARD_LAYOUT, read: getDashboardLayoutUI, write: setDashboardLayoutUI });

export const useDashboardLayout = store.use;
export const getDashboardLayoutSnapshot = store.getSnapshot;
export const subscribeDashboardLayout = store.subscribe;
/** Read the saved layout again (a window regained focus; or a test). */
export const refreshDashboardLayout = store.refresh;
/** Save a change (a finished layout, or a function from the saved layout to the new one). */
export const saveDashboardLayout = store.save;
/** Tests: forget the read value so each test starts clean. */
export const configureDashboardLayoutStore = store.reset;
