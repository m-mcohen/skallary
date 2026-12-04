// src/ui/lib/page-layout-store.ts
//
// The saved page layout, app-wide: the sidebar, the Help list and Settings, Pages and layout all read it.
// Built by createLayoutStore (src/ui/lib/layout-store.ts), which owns the window-focus refresh and the
// rules for saves that overlap.
import { STANDARD_PAGE_LAYOUT, type PageLayout } from "../../domain/page-layout";
import { getPageLayoutUI, setPageLayoutUI } from "./db-layout";
import { createLayoutStore } from "./layout-store";
import { refreshFirstSteps } from "./first-steps-store";

const store = createLayoutStore<PageLayout>({ standard: STANDARD_PAGE_LAYOUT, read: getPageLayoutUI, write: setPageLayoutUI });

export const usePageLayout = store.use;
export const getPageLayoutSnapshot = store.getSnapshot;
export const subscribePageLayout = store.subscribe;
/** Read the saved layout again (a window regained focus; or a test). */
export const refreshPageLayout = store.refresh;
/** Save a change (a finished layout, or a function from the saved layout to the new one). */
export const savePageLayout: typeof store.save = async (change) => { await store.save(change); refreshFirstSteps(); };
/** Tests: forget the read value so each test starts clean. */
export const configurePageLayoutStore = store.reset;
