// @vitest-environment jsdom
// tests/ui/final-fix-recurring.test.tsx
//
// Recurring > Yearly: a quarterly charge on Water is planned for when a yearly bill covers Water, though the
// as-of month has no Water line. Invented figures only.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import BillsSection from "../../src/ui/BillsSection";
import type { NormalizedTxn } from "../../src/domain/types";

afterEach(cleanup);

const water = ["2026-03-12", "2026-06-12", "2026-09-12", "2026-12-12"].map((date, i) => ({
  sourceTransactionId: `w${i}`, accountId: "a1", date, amountCents: -9000, sourceCategory: "Water",
  merchant: null, isTransfer: false, sourceUpdatedAt: null, payee: "Hillside Water Utility",
})) as NormalizedTxn[];
const accounts = [{ id: "a1", name: "PERSONAL CHECKING (0404)", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }];
const layer = (over: Record<string, unknown> = {}) => ({
  loadDb: async () => ({ base: "" }), getAccounts: async () => accounts, getTransactions: async () => water,
  getRules: async () => [], getAdjustments: async () => [], getCategoryMappings: async () => ({}),
  getCategorySettings: async () => [], getRecurringChoices: async () => [],
  getBudgetedLines: async () => [], getYearPlannedLines: async () => [],
  saveRecurringChoice: async () => {}, deleteRecurringChoice: async () => {},
  ...over,
});

describe("a yearly bill covers a quarterly charge", () => {
  test("Water is listed as having no line when nothing plans it", async () => {
    render(<BillsSection tab="yearly" dataLayer={layer()} asOfDate="2026-12-20" />);
    expect((await screen.findByTestId("audit-unbudgeted")).textContent).toContain("Hillside Water");
  });

  test("Water is not listed when a yearly bill covers it", async () => {
    render(<BillsSection tab="yearly" dataLayer={layer({ getYearPlannedLines: async () => ["Water"] })} asOfDate="2026-12-20" />);
    const box = await screen.findByTestId("audit-unbudgeted");
    expect(box.textContent).toContain("Every recurring charge has a line on your budget.");
    expect(box.textContent).not.toContain("Hillside Water");
  });
});
