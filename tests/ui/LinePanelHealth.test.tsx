// @vitest-environment jsdom
// tests/ui/LinePanelHealth.test.tsx -- the HSA's ledger shows on a line ticked as medical
// spending while the HSA is on: on Medical, not on Groceries, and not at all with the HSA off.
// Values invented.
import { afterEach, beforeAll, expect, test } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BudgetMonth from "../../src/ui/budget/BudgetMonth";
import { makeBudgetLayer, PLAN, TODAY } from "./budget-fixtures";
import type { HealthLedger } from "../../src/domain/pots/health-pot";
import type { HealthPotState } from "../../src/ui/lib/db-pots";

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = RO;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
});
afterEach(() => cleanup());

const LEDGER: HealthLedger = {
  year: 2026, depositsCents: 45000, limitCents: 400000, limitConfirmed: true, limitCarriedFrom: null, roomCents: 355000, overCents: 0,
  since: "2026-01-01", medicalCents: 6000, paidBackCents: 1500, paidStraightCents: 2500, notYetPaidBackCents: 4500,
  account: { id: "hsa", name: "Toy Health Savings" }, balanceCents: null, balanceDate: null,
};
const state = (on: boolean): HealthPotState => ({ pot: { on, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"] }, accountId: "hsa", accountProblem: null, earlierAccountIds: [], limits: [] });

async function openLine(on: boolean, line: string) {
  const user = userEvent.setup();
  const made = makeBudgetLayer({
    lines: [
      { planId: PLAN.id, planningCategory: "Medical", period: null, amountCents: 20000, source: "suggested" as const },
      { planId: PLAN.id, planningCategory: "Groceries", period: null, amountCents: 45000, source: "suggested" as const },
    ],
  });
  made.layer.getHealthPot = async () => state(on);
  // A ledger is offered even when off, so the panel must read the switch itself.
  made.layer.getHealthLedger = async () => LEDGER;
  render(<BudgetMonth planId={PLAN.id} dataLayer={made.layer} today={TODAY} />);
  const row = await screen.findByRole("row", { name: new RegExp(`^${line}\\b`) });
  await user.click(within(row).getByRole("button", { name: line }));
  await screen.findByRole("region", { name: line });
}

test("on the Medical line while the HSA is on", async () => {
  await openLine(true, "Medical");
  expect(await screen.findByTestId("hsa-ledger")).toBeTruthy();
});

test("not on Groceries", async () => {
  await openLine(true, "Groceries");
  await new Promise((done) => setTimeout(done, 50));
  expect(screen.queryByTestId("hsa-ledger")).toBeNull();
});

test("not at all with the HSA off", async () => {
  await openLine(false, "Medical");
  await new Promise((done) => setTimeout(done, 50));
  expect(screen.queryByTestId("hsa-ledger")).toBeNull();
});
