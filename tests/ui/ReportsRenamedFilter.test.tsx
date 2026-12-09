// @vitest-environment jsdom
// tests/ui/ReportsRenamedFilter.test.tsx -- a remembered or linked Reports filter on "Gas" follows
// the starter rename to "Gasoline", and a household that kept "Gas" keeps it.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ReportsSection from "../../src/ui/ReportsSection";
import type { Account, NormalizedTxn } from "../../src/domain/types";
import { customPeriod } from "../../src/domain/period";
import { configurePeriodStore, syncPeriodFromHash } from "../../src/ui/lib/period-store";

import { mockChartBase } from "./charts/mock-chart-base";

vi.mock("../../src/ui/charts/ChartBase", async () => (await import("./charts/mock-chart-base")).default);
const charts = mockChartBase();

beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = ResizeObserverStub;
});
beforeEach(() => {
  window.localStorage.clear();
  configurePeriodStore({ asOf: () => "2026-10-02" });
});
beforeEach(() => charts.reset());
afterEach(() => {
  cleanup();
  window.location.hash = "";
});


const accounts = [{ id: "a1", name: "JOINT", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }] as Account[];
const t = (id: string, date: string, amountCents: number, sourceCategory: string) =>
  ({ sourceTransactionId: id, accountId: "a1", date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null }) as NormalizedTxn;
const layer = (mapping: Record<string, string>, list: NormalizedTxn[]) => ({
  loadDb: async () => ({ base: "" }), getTransactions: async () => list, getAccounts: async () => accounts,
  getRules: async () => [], getAdjustments: async () => [], getCategoryMappings: async () => mapping,
});
const period = customPeriod("2026-08-01", "2026-08-31");
const rows = () => [...document.querySelectorAll("[data-rank-row]")].map((r) => r.getAttribute("data-rank-row"));

test("a later link on Gas, followed while Reports stays open after a hand pick, still follows the rename", async () => {
  window.location.hash = "#/reports?cat=Rent";
  render(<ReportsSection dataLayer={layer({ Gas: "Gasoline" }, [t("g", "2026-08-22", -6000, "Gasoline"), t("r", "2026-08-05", -150000, "Rent")])} period={period} compare="none" />);
  await screen.findByTestId("summary-total");
  expect(rows()).toEqual(["Rent"]);
  fireEvent.click(screen.getByRole("button", { name: "All categories" }));
  await waitFor(() => expect(rows().sort()).toEqual(["Gasoline", "Rent"]));
  await act(async () => { window.location.hash = "#/reports?cat=Gas"; syncPeriodFromHash(); });
  await waitFor(() => expect(rows()).toEqual(["Gasoline"]));
});

for (const how of ["a cat=Gas link", "a remembered Gas"] as const) {
  describe(how, () => {
    const open = () => {
      if (how === "a cat=Gas link") window.location.hash = "#/reports?cat=Gas";
      else { window.localStorage.setItem("financial-future.report-categories", JSON.stringify(["Gas"])); window.location.hash = "#/reports"; }
    };
    test("after the rename (history has Gasoline, no Gas) it still shows the Gasoline spending", async () => {
      open();
      render(<ReportsSection dataLayer={layer({ Gas: "Gasoline" }, [t("g", "2026-08-22", -6000, "Gas"), t("r", "2026-08-05", -150000, "Rent")])} period={period} compare="none" />);
      await screen.findByTestId("summary-total");
      expect(rows()).toEqual(["Gasoline"]);
    });
    test("a skipped pair keeps its old name: Gasoline's spending is not shown under a Gas filter", async () => {
      open();
      // The budget kept Gas, the rename was skipped (no Gas to Gasoline mapping), only Gasoline has charges.
      render(<ReportsSection dataLayer={layer({}, [t("n", "2026-08-23", -1000, "Gasoline"), t("r", "2026-08-05", -150000, "Rent")])} period={period} compare="none" />);
      await screen.findByRole("tab", { name: "Spending" });
      await new Promise((r) => setTimeout(r, 300));
      expect(rows()).toEqual([]);
    });
    test("a household mapping Gas to Gasoline and Natural Gas to Gas keeps Gas as its own line", async () => {
      open();
      render(<ReportsSection dataLayer={layer({ Gas: "Gasoline", "Natural Gas": "Gas" }, [t("n", "2026-08-22", -6000, "Natural Gas"), t("g", "2026-08-23", -1000, "Gas"), t("r", "2026-08-05", -150000, "Rent")])} period={period} compare="none" />);
      await screen.findByTestId("summary-total");
      expect(rows()).toEqual(["Gas"]);
    });
    test("a household that kept Gas (a skipped pair) still sees Gas", async () => {
      open();
      render(<ReportsSection dataLayer={layer({}, [t("g", "2026-08-22", -6000, "Gas"), t("n", "2026-08-23", -1000, "Gasoline"), t("r", "2026-08-05", -150000, "Rent")])} period={period} compare="none" />);
      await screen.findByTestId("summary-total");
      expect(rows()).toEqual(["Gas"]);
    });
  });
}
