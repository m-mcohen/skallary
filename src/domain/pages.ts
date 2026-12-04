// src/domain/pages.ts -- the built-in pages, as plain data (no icons, no React).
//
// The sidebar's own list (src/ui/shell/nav.ts) adds icons and tabs on top of
// this; a test keeps the two lists the same. The layout rules in
// page-layout.ts work on this list, so they can be checked without a browser.

export type PageGroup = "record" | "plan" | "model" | "other";

export interface PageRef {
  id: string;
  label: string;
  group: PageGroup;
}

/** Every built-in page, in the standard sidebar order. */
export const PAGES: readonly PageRef[] = [
  { id: "dashboard", label: "Dashboard", group: "record" },
  { id: "accounts", label: "Accounts", group: "record" },
  { id: "transactions", label: "Transactions", group: "record" },
  { id: "reports", label: "Reports", group: "record" },
  { id: "budget", label: "Budget", group: "plan" },
  { id: "recurring", label: "Recurring", group: "plan" },
  { id: "goals", label: "Goals", group: "plan" },
  { id: "whatif", label: "What if", group: "model" },
  { id: "forecast", label: "Forecast", group: "model" },
  { id: "notes", label: "Notes", group: "other" },
  { id: "settings", label: "Settings", group: "other" },
  { id: "help", label: "Help", group: "other" },
];
