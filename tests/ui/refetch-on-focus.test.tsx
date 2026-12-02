// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useRefetchOnFocus } from "../../src/ui/lib/useRefetchOnFocus";
import WhatIfSection, { type WhatIfDataLayer } from "../../src/ui/what-if/WhatIfSection";
import WishlistSection from "../../src/ui/WishlistSection";
import type { Db } from "../../src/ui/lib/db";
import type { Scenario } from "../../src/domain/scenario";
import type { WhatIf } from "../../src/domain/what-if";
import type { WishlistItem } from "../../src/domain/plan-types";
import { DEFAULT_SALARY_ASSUMPTIONS } from "../../src/domain/salary";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("focus calls reload", () => {
  const reload = vi.fn();
  renderHook(() => useRefetchOnFocus(reload));
  expect(reload).not.toHaveBeenCalled();
  fireEvent.focus(window);
  expect(reload).toHaveBeenCalledTimes(1);
});

test("two events within a second reload once", () => {
  let now = 10_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const reload = vi.fn();
  renderHook(() => useRefetchOnFocus(reload));
  fireEvent.focus(window);
  now += 999;
  fireEvent(document, new Event("visibilitychange"));
  expect(reload).toHaveBeenCalledTimes(1);
  now += 1;
  fireEvent.focus(window);
  expect(reload).toHaveBeenCalledTimes(2);
});

test("visibilitychange reloads only when visible", () => {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const reload = vi.fn();
  renderHook(() => useRefetchOnFocus(reload));
  fireEvent(document, new Event("visibilitychange"));
  expect(reload).not.toHaveBeenCalled();
  visibility.mockReturnValue("visible");
  fireEvent(document, new Event("visibilitychange"));
  expect(reload).toHaveBeenCalledTimes(1);
});

test("focus uses the latest reload callback without resetting the limit", () => {
  let now = 10_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const first = vi.fn();
  const latest = vi.fn();
  const { rerender } = renderHook(({ reload }) => useRefetchOnFocus(reload), { initialProps: { reload: first } });
  fireEvent.focus(window);
  rerender({ reload: latest });
  fireEvent.focus(window);
  expect(latest).not.toHaveBeenCalled();
  now += 1_000;
  fireEvent.focus(window);
  expect(first).toHaveBeenCalledTimes(1);
  expect(latest).toHaveBeenCalledTimes(1);
});

test("unmount removes both event listeners", () => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const reload = vi.fn();
  const { unmount } = renderHook(() => useRefetchOnFocus(reload));
  unmount();
  fireEvent.focus(window);
  fireEvent(document, new Event("visibilitychange"));
  expect(reload).not.toHaveBeenCalled();
});

test("What if shows a what-if added while away", async () => {
  let rows: Scenario[] = [];
  let whatIfs: WhatIf[] = [];
  const dataLayer: Partial<WhatIfDataLayer> = {
    loadDb: async () => ({}) as Db,
    listScenarios: async () => rows,
    listWhatIfs: async () => whatIfs,
    getBudgetLines: async () => [],
    getSalarySettings: async () => DEFAULT_SALARY_ASSUMPTIONS,
    listGoals: async () => [],
    getAccounts: async () => [],
    getAccountBalances: async () => [],
    listGoalAccountLinks: async () => [],
    getTransactions: async () => [],
    getLifestyleGroups: async () => null,
  };
  render(<WhatIfSection planId="demo-year" dataLayer={dataLayer} />);
  await screen.findByText("No what-ifs yet. Start one.");
  fireEvent.blur(window);
  rows = [{ id: "rent-up", planId: "demo-year", name: "Rent up", isDefault: false, income: { kind: "plan" }, expenseDeltas: [], createdAt: "2026-12-02" }];
  whatIfs = [{ scenarioId: "rent-up", salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] }];
  expect(screen.queryByRole("option", { name: "Rent up" })).toBeNull();
  fireEvent.focus(window);
  await screen.findByRole("option", { name: "Rent up" });
  await waitFor(() => expect((screen.getByLabelText("What-if") as HTMLSelectElement).value).toBe("rent-up"));
});

test("Wish list shows an item added while away", async () => {
  let items: WishlistItem[] = [];
  render(<WishlistSection dataLayer={{ loadDb: async () => ({}) as Db, listWishlistItems: async () => items }} />);
  await screen.findByText("No wishlist items yet");
  fireEvent.blur(window);
  items = [{ id: "trip", name: "Trip", costCents: 200_000, kind: "wish", targetDate: null, priority: 1, planningCategory: null }];
  expect(screen.queryByText("Trip")).toBeNull();
  fireEvent.focus(window);
  await screen.findByText("Trip");
  expect(screen.queryByText("No wishlist items yet")).toBeNull();
});

test("a failed refresh on focus keeps the What if screen and an open dialog's typing", async () => {
  let fail = false;
  const rows: Scenario[] = [{ id: "rent-up", planId: "demo-year", name: "Rent up", isDefault: false, income: { kind: "plan" }, expenseDeltas: [], createdAt: "2026-12-02" }];
  const whatIfs: WhatIf[] = [{ scenarioId: "rent-up", salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] }];
  const dataLayer: Partial<WhatIfDataLayer> = {
    loadDb: async () => ({}) as Db,
    listScenarios: async () => rows,
    listWhatIfs: async () => { if (fail) throw new Error("server gone"); return whatIfs; },
    getBudgetLines: async () => [],
    getSalarySettings: async () => DEFAULT_SALARY_ASSUMPTIONS,
    listGoals: async () => [],
    getAccounts: async () => [],
    getAccountBalances: async () => [],
    listGoalAccountLinks: async () => [],
    getTransactions: async () => [],
    getLifestyleGroups: async () => null,
  };
  render(<WhatIfSection planId="demo-year" dataLayer={dataLayer} />);
  fireEvent.click(await screen.findByRole("button", { name: "Add a cost" }));
  const field = (await screen.findByLabelText("Name of the change")) as HTMLInputElement;
  fireEvent.change(field, { target: { value: "Music lessons" } });
  fail = true;
  fireEvent.focus(window);
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText(/could not be read/)).toBeNull();
  expect((screen.getByLabelText("Name of the change") as HTMLInputElement).value).toBe("Music lessons");
});

test("a failed refresh on focus keeps the wish list as it was", async () => {
  let fail = false;
  const items: WishlistItem[] = [{ id: "trip", name: "Trip", costCents: 200_000, kind: "wish", targetDate: null, priority: 1, planningCategory: null }];
  render(<WishlistSection dataLayer={{ loadDb: async () => ({}) as Db, listWishlistItems: async () => { if (fail) throw new Error("server gone"); return items; } }} />);
  await screen.findByText("Trip");
  fail = true;
  fireEvent.focus(window);
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("Couldn't load the wishlist")).toBeNull();
  expect(screen.getByText("Trip")).toBeTruthy();
});
