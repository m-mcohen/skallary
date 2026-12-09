// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import HelpSection from "../../src/ui/help/HelpSection";
import SiteHeader from "../../src/ui/shell/SiteHeader";
import { NAV, resolveRoute } from "../../src/ui/shell/nav";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { SidebarProvider } from "../../src/components/ui/sidebar";
let features = { ...ON };
let pages = { hidden: [] as string[], order: {} };
vi.mock("../../src/ui/lib/household-features-store", () => ({ useHouseholdFeatures: () => features, refreshHouseholdFeatures: () => {} }));
vi.mock("../../src/ui/lib/page-layout-store", () => ({ usePageLayout: () => pages }));
afterEach(() => { cleanup(); features = { ...ON }; pages = { hidden: [], order: {} }; });
test("Help hides extra discovery while old articles and restoration still open", () => {
  features.yearlyBills = false; pages.hidden = ["goals", "whatif"];
  render(<HelpSection selectedKey="goals.wishlist" />);
  const nav = within(screen.getByRole("navigation", { name: "Help articles" }));
  expect(nav.queryByRole("link", { name: "Recurring: Yearly bills" })).toBeNull();
  expect(nav.queryByRole("link", { name: "Goals: Wish List" })).toBeNull();
  expect(nav.queryByRole("link", { name: "What if" })).toBeNull();
  expect(nav.getByRole("link", { name: "Settings: Pages and layout" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: /Wish List/ })).toBeTruthy();
  expect(resolveRoute({ section: "budget", tab: "yearly" }).tab?.id).toBe("yearly");
});
test("hiding What if removes the global picker without changing the selected scenario", () => {
  pages.hidden = ["whatif"];
  const pick = vi.fn();
  render(<SidebarProvider><SiteHeader item={NAV[0]} tab={null} planName="2026" scenarios={[{ id: "w", name: "New home" } as any]} scenarioId="w" onPickScenario={pick} /></SidebarProvider>);
  expect(screen.queryByTestId("overlay-trigger")).toBeNull();
  expect(pick).not.toHaveBeenCalled();
});
