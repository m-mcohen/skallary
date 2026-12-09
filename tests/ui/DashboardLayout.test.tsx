// @vitest-environment jsdom
// tests/ui/DashboardLayout.test.tsx
// The Dashboard draws its sections and cards in the household's saved layout. Fixture copied from
// tests/ui/DashboardOrder.test.tsx; the two layout reads are stubbed through fetch, so the real
// stores run. Order is read from data-dash-slot, because data-dash-section (pinned by
// DashboardOrder.test.tsx) is left exactly as it was.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";

import { configureDashboardLayoutStore } from "../../src/ui/lib/dashboard-layout-store";
import { configurePageLayoutStore } from "../../src/ui/lib/page-layout-store";
import DashboardSection from "../../src/ui/DashboardSection";
import type { HeadState } from "../../src/ui/lib/useMastheadSummary";
import type { MonthSource } from "../../src/domain/dashboard-month";
import type { BudgetLine } from "../../src/domain/plan-types";
import type { Account, NormalizedTxn } from "../../src/domain/types";
import { spendingCurves } from "../../src/domain/spending-curve";

const TODAY = "2026-10-02";

const accounts: Account[] = [
  { id: "card", name: "Card", type: "credit", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
];
let n = 0;
const t = (date: string, amountCents: number, sourceCategory = "Groceries", over: Partial<NormalizedTxn> = {}): NormalizedTxn =>
  ({ sourceTransactionId: `t${n++}`, accountId: "card", date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null, payee: "Store", ...over }) as NormalizedTxn;

// By hand (the same months as tests/domain/dashboard-month.test.ts):
//   July:   $25.00 + $100.00 + $50.00 = $175.00 spent, no income
//   August: Rent $200.00; Groceries $30.00 + $70.00 + $15.00 = $315.00 spent
//           income $5,000.00 + $1,000.00 = $6,000.00; left over $5,685.00
//   October so far: $40.00 on the 1st
const txns: NormalizedTxn[] = [
  t("2026-07-01", -2500),
  t("2026-07-05", -10000),
  t("2026-07-31", -5000),
  t("2026-08-01", -20000, "Rent"),
  t("2026-08-02", -3000),
  t("2026-08-25", -7000),
  t("2026-08-31", -1500),
  t("2026-08-15", 500000, "Paychecks", { payee: "Employer" }),
  t("2026-08-30", 100000, "Paychecks", { payee: "Employer" }),
  t("2026-10-01", -4000),
];
const line = (planningCategory: string, amountCents: number, period: string | null = null): BudgetLine => ({ planId: "p", planningCategory, period, amountCents });
// August's budget by hand: Rent $200.00 + Groceries $150.00 (August's own amount) = $350.00.
const budgetLines = [line("Rent", 20000), line("Groceries", 10000), line("Groceries", 15000, "2026-08"), line("Paychecks", 500000)];

const monthSource: MonthSource = { prepared: txns, accounts, mapping: {}, budgetLines, today: TODAY, firstMonth: "2026-07" };

// Today's figures, as the top of the app reads them: Monthly budget is $7,000.00,
// not August's $350.00, so a tile that followed the month would show.
const summary = {
  reading: { drawableCents: 7500000, burnCents: 700000, runwayMonths: 10.7, crossPeriod: "2027-08", series: [] },
  baselineSeries: null,
  scenarioLabel: null,
  heldBackCents: 1800000,
  recurringCents: 600000,
  variableCents: 100000,
  accountCount: 7,
  uncategorizedCount: 0,
  ruleCount: 100,
  lastSyncedAt: "2026-10-02T08:00:00-04:00",
  trailingCents: 650000,
  lastSeedAt: "2026-09-02T14:07:00-04:00",
  reseedDue: false,
  // This month so far, as the Dashboard reads it today: Oct 1 to Oct 2.
  spentThisMonth: {
    period: { preset: "this-month", from: "2026-10-01", to: "2026-10-02" },
    cents: 4000,
    baseline: { range: { from: "2026-09-01", to: "2026-09-02" }, cents: 0, byCategory: { Groceries: 0 } },
    leftOverCents: -4000,
    savingCents: 0,
    topCategories: [{ category: "Groceries", cents: 4000 }],
  },
  incomeThisMonth: {
    period: { preset: "this-month", from: "2026-10-01", to: "2026-10-02" },
    cents: 0,
    baseline: { range: { from: "2026-09-01", to: "2026-09-02" }, cents: 0 },
    investmentIncomeCents: 0,
    topSources: [],
  },
  spendingCurves: null,
} as unknown as HeadState;

const withSource = (over: Partial<MonthSource> = {}) => ({ ...summary, monthSource: { ...monthSource, ...over } }) as HeadState;
const props = { planId: "p1", onChanged: () => {} };



const STANDARD_SLOTS = ["chart", "spending-income", "period-comparison", "waiting", "yearly", "tiles", "recurring", "goals", "budget"];
const standard = { hidden: [], shownAnyway: [], sections: [], cards: {} };

function stubLayouts(dash: Record<string, unknown> = {}, pages: Record<string, unknown> = {}) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    if (u.endsWith("/settings/dashboard-layout")) return new Response(JSON.stringify({ ...standard, ...dash }), { status: 200 });
    if (u.endsWith("/settings/page-layout")) return new Response(JSON.stringify({ hidden: [], order: {}, ...pages }), { status: 200 });
    throw new Error("not connected");
  }));
}

const slots = (root: HTMLElement) => [...root.querySelectorAll("[data-dash-slot]")].map((e) => e.getAttribute("data-dash-slot"));
const withCurves = () => ({ ...withSource(), spendingCurves: spendingCurves(txns, accounts, {}, TODAY) }) as HeadState;
const cardIn = (root: HTMLElement, id: string) => root.querySelector(`[data-dash-card="${id}"]`);

beforeEach(() => {
  window.history.replaceState(null, "", "#/dashboard");
  configureDashboardLayoutStore();
  configurePageLayoutStore();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test("the standard layout keeps today's order, and the old section attribute is untouched", async () => {
  stubLayouts();
  const { container } = render(<DashboardSection {...props} summary={withCurves()} />);
  expect(slots(container)).toEqual(STANDARD_SLOTS);
  expect([...container.querySelectorAll("[data-dash-section]")].map((e) => e.getAttribute("data-dash-section"))).toEqual(
    ["month", "chart", "spending-income", "period-comparison", "waiting", "tiles", "recurring", "goals", "budget"],
  );
  expect(container.querySelector('[data-dash-slot="yearly"]')!.hasAttribute("data-dash-section")).toBe(false);
});

test("sections render in the saved order", async () => {
  stubLayouts({ sections: ["goals"] });
  const { container } = render(<DashboardSection {...props} summary={withCurves()} />);
  await waitFor(() => expect(slots(container)).toEqual(["goals", "chart", "spending-income", "period-comparison", "waiting", "yearly", "tiles", "recurring", "budget"]));
});

test("cards render in the saved order inside their section", async () => {
  stubLayouts({ cards: { tiles: ["trailing"] } });
  const { container } = render(<DashboardSection {...props} summary={withCurves()} />);
  await waitFor(() => {
    const tiles = [...container.querySelectorAll('[data-dash-slot="tiles"] [data-dash-card]')].map((e) => e.getAttribute("data-dash-card"));
    expect(tiles).toEqual(["trailing", "drawable", "burn", "held-back"]);
  });
});

test("a hidden card is not on the page and its neighbors are", async () => {
  stubLayouts({ hidden: ["burn"] });
  const { container } = render(<DashboardSection {...props} summary={withCurves()} />);
  await waitFor(() => expect(cardIn(container, "burn")).toBeNull());
  expect(cardIn(container, "drawable")).not.toBeNull();
  expect(cardIn(container, "held-back")).not.toBeNull();
});

test("a section with all cards hidden is not on the page", async () => {
  stubLayouts({ hidden: ["fixed-costs", "variable-costs"] });
  const { container } = render(<DashboardSection {...props} summary={withCurves()} />);
  await waitFor(() => expect(container.querySelector('[data-dash-slot="budget"]')).toBeNull());
  expect(container.querySelector('[data-dash-slot="goals"]')).not.toBeNull();
});

test("the Goals card goes with a hidden Goals page, and comes back when shown anyway", async () => {
  stubLayouts({}, { hidden: ["goals"] });
  const first = render(<DashboardSection {...props} summary={withCurves()} />);
  await waitFor(() => expect(first.container.querySelector('[data-dash-slot="goals"]')).toBeNull());
  first.unmount();
  configureDashboardLayoutStore();
  configurePageLayoutStore();
  stubLayouts({ shownAnyway: ["goals"] }, { hidden: ["goals"] });
  const second = render(<DashboardSection {...props} summary={withCurves()} />);
  await waitFor(() => expect(second.container.querySelector('[data-dash-slot="goals"]')).not.toBeNull());
});

test("a past month uses the same layout", async () => {
  window.history.replaceState(null, "", "#/dashboard?month=2026-08");
  stubLayouts({ sections: ["goals"] });
  const { container } = render(<DashboardSection {...props} summary={withSource()} />);
  await waitFor(() => expect(slots(container)).toEqual(["goals", "chart", "spending-income", "period-comparison", "waiting", "tiles", "recurring", "budget"]));
});

test("with everything hidden the month bar and the bring-back line remain", async () => {
  const everyCard = ["chart", "this-month", "income", "period-comparison", "waiting", "yearly", "drawable", "burn", "held-back", "trailing", "recurring", "goals", "fixed-costs", "variable-costs"];
  stubLayouts({ hidden: everyCard });
  const { container, findByTestId } = render(<DashboardSection {...props} summary={withCurves()} />);
  expect((await findByTestId("dash-all-hidden")).textContent).toBe("Every card is hidden. Press Customize to bring them back.");
  expect(slots(container)).toEqual([]);
  expect(container.querySelector('[data-dash-section="month"]')).not.toBeNull();
});
