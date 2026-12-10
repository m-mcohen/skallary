// @vitest-environment jsdom
// tests/ui/PeriodComparisonCard.test.tsx -- the Dashboard's Compare periods card: seven ranges in each
// picker, Last 3 months against Last 12 months at first, monthly averages and their differences, lines
// by the size of the difference, the dates counted, "so far", and the empty state. Values invented.
import { afterEach, beforeAll, expect, test } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import PeriodComparisonCard from "../../src/ui/dashboard/PeriodComparisonCard";
import type { MonthSource } from "../../src/domain/dashboard-month";
import type { Account, NormalizedTxn } from "../../src/domain/types";

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver ??= RO;
});
afterEach(cleanup);

const TODAY = "2026-12-09";
const accounts: Account[] = [
  { id: "chk", name: "Checking", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
];
let n = 0;
const t = (date: string, amountCents: number, sourceCategory: string): NormalizedTxn =>
  ({ sourceTransactionId: `t${n++}`, accountId: "chk", date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null, payee: "Invented Store" }) as NormalizedTxn;

// By hand. Dec 2025 to Nov 2026: pay $3,000.00 on the 1st and Groceries $100.00 on the 5th of every month;
// Dining $60.00 on the 20th of Sep, Oct and Nov only. This month: pay on the 1st, Groceries $20.00 on the 3rd.
//   Last 3 months, a month:  spending $160.00, income $3,000.00, left over $2,840.00; Groceries $100.00, Dining $60.00
//   Last 12 months, a month: spending $115.00, income $3,000.00, left over $2,885.00; Groceries $100.00, Dining $15.00
const txns: NormalizedTxn[] = [];
for (let i = 0; i < 12; i++) {
  const month = i === 0 ? "2025-12" : `2026-${String(i).padStart(2, "0")}`;
  txns.push(t(`${month}-01`, 300_000, "Paychecks"), t(`${month}-05`, -10_000, "Groceries"));
  if (i >= 9) txns.push(t(`${month}-20`, -6_000, "Dining"));
}
txns.push(t("2026-12-01", 300_000, "Paychecks"), t("2026-12-03", -2_000, "Groceries"));

const source = (prepared: NormalizedTxn[] = txns): MonthSource => ({ prepared, accounts, mapping: {}, budgetLines: [], today: TODAY, firstMonth: "2025-12" });

const cells = (table: HTMLElement) =>
  within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));

test("each picker offers the seven ranges", async () => {
  render(<PeriodComparisonCard source={source()} />);
  const user = userEvent.setup();
  for (const name of ["First period", "Second period"]) {
    await user.click(screen.getByRole("combobox", { name }));
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["This month", "Last month", "Last 3 months", "Last 6 months", "Last 12 months", "This year", "Last year"]);
    await user.keyboard("{Escape}");
  }
});

test("at first, Last 3 months against Last 12 months as monthly averages, lines by the size of the difference", () => {
  render(<PeriodComparisonCard source={source()} />);
  expect(screen.getByRole("combobox", { name: "First period" }).textContent).toContain("Last 3 months");
  expect(screen.getByRole("combobox", { name: "Second period" }).textContent).toContain("Last 12 months");
  // The same dates Reports shows for Last 3 and Last 12 months; December so far is in the dates, not the average.
  expect(screen.getByTestId("compare-dates-first").textContent).toBe("Sep 1 to Dec 9, 2026, so far. Dec 2026 is not over, so it is not in the average.");
  expect(screen.getByTestId("compare-dates-second").textContent).toBe("Dec 1, 2025 to Dec 9, 2026, so far. Dec 2026 is not over, so it is not in the average.");
  expect(cells(screen.getByRole("table", { name: "Spending, income and left over" }))).toEqual([
    ["Spending", "$160.00", "$115.00", "-$45.00"],
    ["Income", "$3,000.00", "$3,000.00", "$0.00"],
    ["Left over", "$2,840.00", "$2,885.00", "+$45.00"],
  ]);
  expect(cells(screen.getByRole("table", { name: "Spending by line" }))).toEqual([
    ["Dining", "$60.00", "$15.00", "-$45.00"],
    ["Groceries", "$100.00", "$100.00", "$0.00"],
  ]);
  expect(screen.getByText(/a what-if never changes it/)).toBeTruthy();
});

test("this month so far against last month: the dates say so far, and last month counts the same days", async () => {
  render(<PeriodComparisonCard source={source()} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: "First period" }));
  await user.click(await screen.findByRole("option", { name: "This month" }));
  await user.click(screen.getByRole("combobox", { name: "Second period" }));
  await user.click(await screen.findByRole("option", { name: "Last month" }));
  expect(screen.getByTestId("compare-dates-first").textContent).toBe("Dec 1 to Dec 9, 2026, so far.");
  expect(screen.getByTestId("compare-dates-second").textContent).toBe("Nov 1 to Nov 9, 2026: the same days as this month so far.");
  // Dec 1 to 9: Groceries $20.00. Nov 1 to 9: Groceries $100.00; Dining on the 20th is outside.
  expect(cells(screen.getByRole("table", { name: "Spending, income and left over" }))[0]).toEqual(["Spending", "$20.00", "$100.00", "+$80.00"]);
  expect(cells(screen.getByRole("table", { name: "Spending by line" }))).toEqual([["Groceries", "$20.00", "$100.00", "+$80.00"]]);
});

test("with no history before this month there is nothing to compare", () => {
  render(<PeriodComparisonCard source={source([t("2026-12-03", -2_000, "Groceries")])} />);
  expect(screen.getByText("No earlier data to compare.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

test("a range reaching back before the records says it counts only the months there are", async () => {
  render(<PeriodComparisonCard source={source(txns.filter((x) => x.date >= "2026-09-01"))} />);
  expect(screen.getByTestId("compare-dates-second").textContent).toBe("Sep 1 to Dec 9, 2026, so far. Dec 2026 is not over, so it is not in the average. Only the 3 months in your records.");
});
