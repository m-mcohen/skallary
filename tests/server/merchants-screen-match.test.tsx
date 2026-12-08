// @vitest-environment jsdom
// GET /api/merchant-spending and GET /api/transaction-list agree with the Reports screen: the
// screen's own data path (its real reads, against a running server) ranks the merchants, and its
// figures equal the routes'. Invented data: a partner's card and an old card that do not count,
// a correction, a transfer pair, a rename and a gift paid from the charity pot.
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ReportsSection from "../../src/ui/ReportsSection";
import { customPeriod } from "../../src/domain/period";
import { formatCents } from "../../src/domain/money";
import { REFUNDS_LABEL } from "../../src/domain/report-view";
import { MAASER_CATEGORY } from "../../src/domain/maaser-pot";
import { configurePeriodStore } from "../../src/ui/lib/period-store";
import type { MerchantsReport, TransactionsList } from "../../src/domain/merchant-report";
import { startMerchantsFixture, type MerchantsFixture } from "./merchants-fixture";

vi.mock("../../src/ui/charts/ChartBase", async () => (await import("../ui/charts/mock-chart-base")).default);

let fx: MerchantsFixture;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = ResizeObserverStub;
  fx = await startMerchantsFixture("skl-merchants-screen-");
  // The screen fetches "/api/..." from its own page; here that page is the test server.
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => realFetch(url.startsWith("/") ? fx.origin + url : url, init));
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await fx.close();
});
beforeEach(() => {
  window.localStorage.clear();
  configurePeriodStore({ asOf: () => "2026-12-07" });
  window.location.hash = "#/reports?tab=spending&group=merchant";
});
afterEach(() => {
  cleanup();
  window.location.hash = "";
});

const route = async <T,>(path: string): Promise<T> => (await realFetch(`${fx.origin}/api${path}`)).json() as Promise<T>;
const text = (id: string) => screen.getByTestId(id).textContent;
const rankNames = () => [...document.querySelectorAll("[data-rank-row]")].map((r) => r.getAttribute("data-rank-row"));
// A ranked row's test id is the merchant's name as it stands.
const idOf = (name: string) => name;
const quarter = customPeriod("2026-01-01", "2026-03-31");
const showQuarter = async (categories: string[]) => {
  render(<ReportsSection period={quarter} compare="none" categories={categories} />);
  await screen.findByTestId("summary-total");
};

async function expectScreenMatches(r: MerchantsReport, categories: string[]) {
  await showQuarter(categories);
  expect(rankNames().filter((n) => n !== REFUNDS_LABEL)).toEqual(r.merchants.map((m) => m.merchant));
  for (const m of r.merchants) {
    expect(text(`rank-total-${idOf(m.merchant)}`)).toBe(formatCents(m.spentCents));
    expect(text(`rank-share-${idOf(m.merchant)}`)).toBe(m.share);
  }
  expect(text("summary-total")).toBe(formatCents(r.totalCents));
  // A vanished refund must not pass by accident: the fixture's refund is on Groceries, in both cases.
  expect(r.refundsCents).toBeLessThan(0);
  expect(text("summary-purchases")).toContain(formatCents(r.purchasesCents));
  // The screen words refunds as "less $X that came back"; the route keeps the sign of money back.
  expect(text("summary-refunds")).toContain(formatCents(-r.refundsCents!));
}

test("skl merchants' route gives the Reports screen's merchants, totals and shares", async () => {
  const r = await route<MerchantsReport>("/merchant-spending?from=2026-01-01&to=2026-03-31");
  expect(r.merchants.length).toBeGreaterThan(2);
  await expectScreenMatches(r, []);
});

test("narrowed to a budget line, the two still agree", async () => {
  const r = await route<MerchantsReport>("/merchant-spending?from=2026-01-01&to=2026-03-31&line=Groceries");
  expect(r.line).toBe("Groceries");
  expect(r.merchants.map((m) => m.merchant)).toEqual(["Corner Grocer", "Noodle Bar"]);
  await expectScreenMatches(r, ["Groceries"]);
});

test("the transaction list adds up to the same total, row for row", async () => {
  const list = await route<TransactionsList>("/transaction-list?from=2026-01-01&to=2026-03-31");
  const r = await route<MerchantsReport>("/merchant-spending?from=2026-01-01&to=2026-03-31");
  expect(list.totalCents).toBe(r.totalCents);
  expect(list.rows.reduce((s, x) => s + x.amountCents, 0)).toBe(list.totalCents);
  expect(list.rows.some((x) => x.account === "Old Card" || x.account === "Partner Card")).toBe(false);
  expect(list.rows.find((x) => x.date === "2026-03-18")).toMatchObject({ merchant: "Noodle Bar", line: "Groceries" });
  const gift = list.rows.find((x) => x.merchant === "Food Bank")!;
  expect(gift).toMatchObject({ amountCents: 3600, account: "Giving Account" });
  expect(list.leftOut).toBeGreaterThan(0);
  // The screen lists the gift under the same budget line, for the same amount.
  await showQuarter([gift.line]);
  expect(rankNames()).toEqual(["Food Bank"]);
  expect(text(`rank-total-${idOf("Food Bank")}`)).toBe(formatCents(gift.amountCents));
  expect(gift.line).toBe(MAASER_CATEGORY);
});

test("a bad argument is refused in plain words", async () => {
  const res = await fetch(fx.origin + "/api/transaction-list?month=2026-13");
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ ok: false, error: "Give the month as YYYY-MM, such as 2026-03." });
});

test("a merchant with spaces only, or no merchant, answers as if none were named", async () => {
  const none = await route<MerchantsReport>("/merchant-spending?from=2026-01-01&to=2026-03-31");
  const blank = await route<MerchantsReport>("/merchant-spending?from=2026-01-01&to=2026-03-31&merchant=%20&line=&limit=%20");
  expect(blank).toEqual(none);
  expect(blank.detail).toBeNull();
  const list = await route<TransactionsList>("/transaction-list?from=2026-01-01&to=2026-03-31&merchant=%20&limit=");
  expect(list.merchant).toBeNull();
  expect(list.limit).toBe(100);
});
