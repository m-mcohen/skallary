// @vitest-environment jsdom
// What a phone gets that a computer does not: the order of the Transactions columns, where a
// category is picked there, and the short comparison name in the budget. How wide things are
// drawn is not something jsdom can say; that is checked in a browser.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BudgetMonth from "../../src/ui/budget/BudgetMonth";
import { SidebarProvider } from "@/components/ui/sidebar";
import SiteHeader from "../../src/ui/shell/SiteHeader";
import TransactionsSection from "../../src/ui/TransactionsSection";
import { NAV } from "../../src/ui/shell/nav";
import type { Account, NormalizedTxn } from "../../src/domain/types";
import { makeBudgetLayer, PLAN, TODAY } from "./budget-fixtures";

function screenWidth(px: number) {
  const phone = px < 768;
  window.matchMedia = ((q: string) => ({ matches: phone, media: q, addEventListener() {}, removeEventListener() {} })) as never;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: px });
}

const width = window.innerWidth;
const media = window.matchMedia;
beforeEach(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = RO;
});
afterEach(() => {
  cleanup();
  window.matchMedia = media;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
});

const layer = () => ({
  loadDb: async () => ({ base: "" }),
  getTransactions: async () =>
    [{ sourceTransactionId: "a", accountId: "a1", date: "2026-09-01", amountCents: -1234, sourceCategory: "Groceries", merchant: null, isTransfer: false, sourceUpdatedAt: null, payee: "Corner Market" }] as NormalizedTxn[],
  getAccounts: async () => [{ id: "a1", name: "JOINT CHECKING (0101)", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }] as Account[],
  getRules: async () => [],
  getAdjustments: async () => [],
  getCategoryMappings: async () => ({}),
  getCategories: async () => ["Groceries", "Rent"],
  fileCategorization: vi.fn(async () => ({ id: 7 })),
  getRecentCategorizations: async () => [],
  getNotes: async () => [],
  getMaaserMarks: async () => [],
});

/** The headings in the order they are drawn: AG Grid may keep another order in the page itself. */
async function headings() {
  await screen.findByText("Corner Market");
  return [...document.querySelectorAll('[role="columnheader"]')]
    .sort((a, b) => Number(a.getAttribute("aria-colindex")) - Number(b.getAttribute("aria-colindex")))
    .map((h) => h.textContent?.trim());
}

const ALL_TIME = { preset: "all", from: null, to: null } as const;

test("on a phone, Transactions starts with the date, the merchant and the amount", async () => {
  screenWidth(360);
  render(<TransactionsSection period={ALL_TIME} dataLayer={layer()} />);
  const shown = await headings();
  expect(shown.slice(0, 3)).toEqual(["Date", "Merchant", "Amount"]);
  // The rest still follow; the category has moved under the merchant rather than gone.
  expect(shown).toContain("Account");
  expect(shown).not.toContain("Category");
});

test("on a phone, the category sits under the merchant and can still be changed there", async () => {
  screenWidth(360);
  const l = layer();
  render(<TransactionsSection period={ALL_TIME} dataLayer={l} />);
  const cell = (await screen.findByText("Corner Market")).closest('[role="gridcell"]') as HTMLElement;
  const user = userEvent.setup();
  await user.click(within(cell).getByTestId("txn-category-a"));
  await user.click(await screen.findByRole("option", { name: "Rent" }));
  expect(l.fileCategorization).toHaveBeenCalledTimes(1);
});

test("on a computer, Transactions keeps its usual columns", async () => {
  screenWidth(1280);
  render(<TransactionsSection period={ALL_TIME} dataLayer={layer()} />);
  const shown = await headings();
  expect(shown.slice(0, 3)).toEqual(["Date", "Account", "Merchant"]);
  expect(shown).toContain("Category");
});

test("a budget line's small text names the comparison without repeating its days", async () => {
  screenWidth(360);
  const { layer: budget } = makeBudgetLayer();
  render(<BudgetMonth planId={PLAN.id} dataLayer={budget} today={TODAY} />);
  const row = await screen.findByRole("row", { name: /^Groceries\b/ });
  const small = within(row).getByText(/^12-month average \S+$/);
  expect(small.textContent).not.toContain(",");
  // The days are still on the screen once, in the table's own heading.
  expect(screen.getByRole("columnheader", { name: /^12-month average, / })).toBeTruthy();
});

test("the what-if menu keeps its name for a screen reader when only its icon is drawn", () => {
  render(<SidebarProvider><SiteHeader item={NAV[0]} tab={null} planName="Plan" scenarios={[]} scenarioId={null} onPickScenario={() => {}} /></SidebarProvider>);
  expect(screen.getByRole("button", { name: "Real numbers" }).querySelector("svg.hidden")).toBeTruthy();
});
