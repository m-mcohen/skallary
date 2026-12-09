// @vitest-environment jsdom
// tests/ui/DashboardCustomize.test.tsx
// The Customize panel on the Dashboard. The two layout stores are real; only fetch is stubbed, so
// what is checked is what the screen sends to the server. Fixture copied from DashboardOrder.test.tsx.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { configureDashboardLayoutStore } from "../../src/ui/lib/dashboard-layout-store";
import { configurePageLayoutStore } from "../../src/ui/lib/page-layout-store";
import { configureFirstStepsStore } from "../../src/ui/lib/first-steps-store";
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




const standard = { hidden: [], shownAnyway: [], sections: [], cards: {} };
let puts: Record<string, unknown>[] = [];
let failPut = false;
let savedLayout: Record<string, unknown> = standard;
let hiddenPages: string[] = [];
let firstStepsBody: unknown = null;

beforeEach(() => {
  window.history.replaceState(null, "", "#/dashboard");
  puts = [];
  failPut = false;
  savedLayout = standard;
  hiddenPages = [];
  firstStepsBody = null;
  configureFirstStepsStore();
  configureDashboardLayoutStore();
  configurePageLayoutStore();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/settings/dashboard-layout")) {
      if (init?.method === "PUT") {
        if (failPut) return new Response("{}", { status: 500 });
        const body = JSON.parse(String(init.body));
        puts.push(body);
        savedLayout = body;
        return new Response(JSON.stringify(body), { status: 200 });
      }
      return new Response(JSON.stringify(savedLayout), { status: 200 });
    }
    if (u.endsWith("/api/first-steps") && firstStepsBody) return new Response(JSON.stringify(firstStepsBody), { status: 200 });
    if (u.endsWith("/settings/page-layout")) return new Response(JSON.stringify({ hidden: hiddenPages, order: {} }), { status: 200 });
    throw new Error("not connected");
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const withCurves = () => ({ ...withSource(), spendingCurves: spendingCurves(txns, accounts, {}, TODAY) }) as HeadState;
const open = async () => {
  const view = render(<DashboardSection {...props} summary={withCurves()} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Customize" }));
  return view;
};
const panel = () => screen.queryByTestId("dash-customize");
const cardIn = (root: HTMLElement, id: string) => root.querySelector(`[data-dash-card="${id}"]`);

test("Customize opens the panel and Done saves the draft", async () => {
  await open();
  const user = userEvent.setup();
  await user.click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(panel()).toBeNull());
  expect(puts).toEqual([{ hidden: ["burn"], shownAnyway: [], sections: [], cards: {} }]);
});

test("the cards below follow the draft before it is saved", async () => {
  const { container } = await open();
  expect(cardIn(container, "burn")).not.toBeNull();
  await userEvent.setup().click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  expect(cardIn(container, "burn")).toBeNull();
  expect(puts).toEqual([]);
});

test("Cancel leaves the saved layout alone", async () => {
  const { container } = await open();
  const user = userEvent.setup();
  await user.click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(panel()).toBeNull();
  expect(puts).toEqual([]);
  expect(cardIn(container, "burn")).not.toBeNull();
});

test("Move down on Goals swaps it with Budget figures", async () => {
  await open();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Move Goals down" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect((puts[0].sections as string[]).slice(-2)).toEqual(["budget", "goals"]);
});

test("Move up on a card moves it inside its section", async () => {
  await open();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Move Held back up" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect((puts[0].cards as Record<string, string[]>).tiles).toEqual(["drawable", "held-back", "burn", "trailing"]);
});

test("Put everything back then Done saves the standard layout", async () => {
  savedLayout = { hidden: ["burn"], shownAnyway: [], sections: ["goals"], cards: {} };
  const view = render(<DashboardSection {...props} summary={withCurves()} />);
  await waitFor(() => expect(cardIn(view.container, "burn")).toBeNull());
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Customize" }));
  await user.click(screen.getByRole("button", { name: "Put everything back" }));
  expect(cardIn(view.container, "burn")).not.toBeNull();
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(puts).toEqual([standard]));
});

test("a disabled Goals card explains restoration and cannot be switched on", async () => {
  hiddenPages = ["goals"];
  const view = render(<DashboardSection {...props} summary={withCurves()} />);
  await waitFor(() => expect(view.container.querySelector('[data-dash-slot="goals"]')).toBeNull());
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Customize" }));
  expect(screen.getByText("Turn this feature on in Settings, Pages and layout to restore this card.")).toBeTruthy();
  expect(screen.getByRole("switch", { name: "Show Goals" }).getAttribute("aria-disabled")).toBe("true");
  await user.click(screen.getByRole("switch", { name: "Show Goals" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(puts).toEqual([]);
});

test("a failed save keeps the panel open and says so", async () => {
  failPut = true;
  await open();
  const user = userEvent.setup();
  await user.click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect((await within(panel()!).findByRole("alert")).textContent).toBe("Could not save. Try again.");
  expect(panel()).not.toBeNull();
});

// Review fixes for the Dashboard slice.

const settle = () => new Promise((r) => setTimeout(r, 30));

test("Done keeps a change another window saved after Customize opened", async () => {
  await open();
  const user = userEvent.setup();
  // Another window hides Goals and saves; this window regains focus and reads it.
  savedLayout = { hidden: ["goals"], shownAnyway: [], sections: [], cards: {} };
  window.dispatchEvent(new Event("focus"));
  await settle();
  await user.click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect([...(puts[0].hidden as string[])].sort()).toEqual(["burn", "goals"]);
});

test("Done keeps the other window's order for what this window did not move", async () => {
  await open();
  const user = userEvent.setup();
  savedLayout = { hidden: [], shownAnyway: [], sections: ["goals"], cards: {} };
  window.dispatchEvent(new Event("focus"));
  await settle();
  await user.click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].sections).toEqual(["goals"]);
  expect(puts[0].hidden).toEqual(["burn"]);
});

test("switches and move buttons are off while a save is in flight", async () => {
  let release: () => void = () => {};
  const base = (globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>);
  vi.stubGlobal("fetch", vi.fn(async (u: string, i?: RequestInit) => {
    if (i?.method === "PUT") await new Promise<void>((r) => { release = r; });
    return base(u, i);
  }));
  await open();
  const user = userEvent.setup();
  await user.click(screen.getByRole("switch", { name: "Show Goals" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  const off =(el: HTMLElement) => el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true" || el.hasAttribute("data-disabled");
  await waitFor(() => expect(off(screen.getByRole("switch", { name: "Show Monthly budget" }))).toBe(true));
  expect(off(screen.getByRole("button", { name: "Move Goals down" }))).toBe(true);
  release();
  await waitFor(() => expect(panel()).toBeNull());
});

test("opening Customize moves focus into the panel", async () => {
  await open();
  expect(panel()!.contains(document.activeElement)).toBe(true);
});

test("Cancel and Done put focus back on the Customize button", async () => {
  await open();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Customize" })));
  await user.click(screen.getByRole("button", { name: "Customize" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(panel()).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Customize" })));
});

test("with only the yearly heads-up shown and a past month chosen, the bring-back line appears", async () => {
  window.history.replaceState(null, "", "#/dashboard?month=2026-08");
  const everyCardButYearly = ["chart", "this-month", "income", "period-comparison", "waiting", "drawable", "burn", "held-back", "trailing", "recurring", "goals", "fixed-costs", "variable-costs"];
  savedLayout = { hidden: everyCardButYearly, shownAnyway: [], sections: [], cards: {} };
  const view = render(<DashboardSection {...props} summary={withSource()} />);
  const line = await screen.findByTestId("dash-all-hidden");
  expect(line.textContent).toContain("Press Customize to bring");
  expect(view.container.querySelector("[data-dash-slot]")).toBeNull();
});

test("the first steps card sits under the month bar, is not a layout card, and stays when every card is hidden", async () => {
  firstStepsBody = {
    show: true, enabled: true, dismissed: false, doneCount: 1,
    steps: [{ id: "layout", label: "Choose your pages and Dashboard cards", href: "#/settings/layout", done: false }],
  };
  const everyCard = ["chart", "this-month", "income", "period-comparison", "waiting", "yearly", "drawable", "burn", "held-back", "trailing", "recurring", "goals", "fixed-costs", "variable-costs"];
  savedLayout = { hidden: everyCard, shownAnyway: [], sections: [], cards: {} };
  const view = render(<DashboardSection {...props} summary={withCurves()} />);
  const card = await screen.findByTestId("first-steps");
  const bar = view.container.querySelector('[data-dash-section="month"]')!;
  expect(bar.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(card.closest("[data-dash-slot]")).toBeNull();
  // The bring-back line does not claim every card is hidden while First steps shows.
  expect((await screen.findByTestId("dash-all-hidden")).textContent).toBe("Every other card is hidden. Press Customize to bring them back.");
  // Customize does not list it.
  await userEvent.setup().click(screen.getByRole("button", { name: "Customize" }));
  expect(within(panel()!).queryByText("First steps")).toBeNull();
});

// Two windows. Window B saves while this window (A) has Customize open, and A is never told (no focus
// event): Done must read the saved layout again and lay only A's own edits on it.

const openWith = async (start: Record<string, unknown>) => {
  savedLayout = start;
  const view = render(<DashboardSection {...props} summary={withCurves()} />);
  await settle();
  await userEvent.setup().click(screen.getByRole("button", { name: "Customize" }));
  return view;
};
const done = async () => userEvent.setup().click(screen.getByRole("button", { name: "Done" }));

test("two windows: a hide in each is kept", async () => {
  await openWith(standard);
  savedLayout = { ...standard, hidden: ["goals"] }; // window B
  await userEvent.setup().click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  await done();
  await waitFor(() => expect(puts).toHaveLength(1));
  expect([...(puts[0].hidden as string[])].sort()).toEqual(["burn", "goals"]);
});

test("two windows: a final Show after a focus refresh overrides the other window's hide", async () => {
  await openWith(standard);
  const user = userEvent.setup();
  await user.click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  savedLayout = { ...standard, hidden: ["burn"] };
  window.dispatchEvent(new Event("focus"));
  await settle();
  await user.click(screen.getByRole("switch", { name: "Show Monthly budget" }));
  expect(screen.getByRole("switch", { name: "Show Monthly budget" }).getAttribute("aria-checked")).toBe("true");
  await done();
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].hidden).toEqual([]);
});

test("two windows: switching a card back on, back to the standard layout, keeps the other window's hide", async () => {
  await openWith({ ...standard, hidden: ["goals"] });
  savedLayout = { ...standard, hidden: ["goals", "burn"] }; // window B hides Monthly budget
  await userEvent.setup().click(screen.getByRole("switch", { name: "Show Goals" }));
  await done();
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].hidden).toEqual(["burn"]);
});

test("two windows: section moves to different sections are both kept", async () => {
  await openWith(standard);
  savedLayout = { ...standard, sections: ["recurring", "chart", "spending-income", "period-comparison", "waiting", "yearly", "tiles", "goals", "budget"] };
  await userEvent.setup().click(screen.getByRole("button", { name: "Move Goals down" }));
  await done();
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].sections).toEqual(["recurring", "chart", "spending-income", "period-comparison", "waiting", "yearly", "tiles", "budget", "goals"]);
});

test("two windows: card moves in the same section are both kept", async () => {
  await openWith(standard);
  savedLayout = { ...standard, cards: { tiles: ["trailing", "drawable", "burn", "held-back"] } };
  await userEvent.setup().click(screen.getByRole("button", { name: "Move Held back up" }));
  await done();
  await waitFor(() => expect(puts).toHaveLength(1));
  expect((puts[0].cards as Record<string, string[]>).tiles).toEqual(["trailing", "drawable", "held-back", "burn"]);
});

test("two windows: card moves in different sections are both kept", async () => {
  await openWith(standard);
  savedLayout = { ...standard, cards: { "spending-income": ["income", "this-month"] } };
  await userEvent.setup().click(screen.getByRole("button", { name: "Move Held back up" }));
  await done();
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].cards).toEqual({ "spending-income": ["income", "this-month"], tiles: ["drawable", "held-back", "burn", "trailing"] });
});

test("two windows: Done with no changes writes nothing", async () => {
  await openWith(standard);
  savedLayout = { ...standard, hidden: ["goals"] };
  await done();
  await waitFor(() => expect(panel()).toBeNull());
  await settle();
  expect(puts).toEqual([]);
  expect(savedLayout).toEqual({ ...standard, hidden: ["goals"] });
});

test("two windows: a card switched off stays off when the other window hides its page", async () => {
  await openWith(standard);
  await userEvent.setup().click(screen.getByRole("switch", { name: "Show Goals" }));
  hiddenPages = ["goals"]; // window B hides the Goals page; this window reads it on focus
  window.dispatchEvent(new Event("focus"));
  await settle();
  await done();
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].hidden).toEqual(["goals"]);
});

test("this month, with only the yearly heads-up on and nothing in it, the bring-back line appears", async () => {
  const everyCardButYearly = ["chart", "this-month", "income", "period-comparison", "waiting", "drawable", "burn", "held-back", "trailing", "recurring", "goals", "fixed-costs", "variable-costs"];
  savedLayout = { hidden: everyCardButYearly, shownAnyway: [], sections: [], cards: {} };
  render(<DashboardSection {...props} summary={withCurves()} />);
  // The heads-up has nothing to look at (its read finds nothing), so it draws nothing.
  const line = await screen.findByTestId("dash-all-hidden");
  expect(line.textContent).toBe("No card has anything to show for this month. Press Customize to bring cards back.");
});

test("Compare periods sits after This month and income, and hides, moves and comes back like any card", async () => {
  const { container } = await open();
  const slotsNow = () => Array.from(container.querySelectorAll("[data-dash-slot]")).map((s) => s.getAttribute("data-dash-slot"));
  expect(slotsNow().slice(0, 3)).toEqual(["chart", "spending-income", "period-comparison"]);
  expect(container.querySelector('[aria-label="Compare periods"]')).not.toBeNull();
  const user = userEvent.setup();
  await user.click(screen.getByRole("switch", { name: "Show Compare periods" }));
  expect(container.querySelector('[data-dash-slot="period-comparison"]')).toBeNull();
  await user.click(screen.getByRole("switch", { name: "Show Compare periods" }));
  expect(container.querySelector('[data-dash-slot="period-comparison"]')).not.toBeNull();
  await user.click(screen.getByRole("button", { name: "Move Compare periods up" }));
  expect(slotsNow().slice(0, 3)).toEqual(["chart", "period-comparison", "spending-income"]);
  await user.click(screen.getByRole("switch", { name: "Show Compare periods" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].hidden).toEqual(["period-comparison"]);
  expect((puts[0].sections as string[]).slice(0, 3)).toEqual(["chart", "period-comparison", "spending-income"]);
  // Put everything back brings it back in its standard place.
  await user.click(screen.getByRole("button", { name: "Customize" }));
  await user.click(screen.getByRole("button", { name: "Put everything back" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(puts).toHaveLength(2));
  expect(puts[1]).toEqual(standard);
  await waitFor(() => expect(slotsNow().slice(0, 3)).toEqual(["chart", "spending-income", "period-comparison"]));
});
