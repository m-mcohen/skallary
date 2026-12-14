// @vitest-environment jsdom
// tests/ui/YearlySuggestionsWords.test.tsx -- the Suggestions from your history box says, on each card, why it
// was suggested and what adding it does; the choice to lower the line's monthly budget reads in plain words,
// sits above the Add button, explains itself behind a question mark, and is what Add sends. Values invented.
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const added: unknown[] = [];
vi.mock("../../src/ui/lib/db-yearly", () => ({
  getProposalsUI: async () => ({
    bills: [{ payeeKey: "example club", accountId: "chk", label: "Example Club", planningCategory: "Memberships",
      amountCents: 12_000, months: ["03"], shareCents: 1_000, lastPaid: "2026-03-04" }],
    raises: [{ planningCategory: "Gifts", label: "December gifts", amountCents: 20_000, when: { kind: "every-year", monthOfYear: "12" },
      basis: [{ month: "2024-12", excessCents: 18_000 }, { month: "2025-12", excessCents: 22_000 }] }],
  }),
  addBillUI: async (bill: unknown) => { added.push(bill); return {}; },
  addRaiseUI: async () => ({}),
}));

import ProposalReview from "../../src/ui/yearly/ProposalReview";

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver ??= RO;
});
afterEach(() => { cleanup(); added.length = 0; });

const LOWER = "Also lower the monthly budget for Memberships by $10.00 so this bill isn't counted twice";

test("each card says why it was suggested and what adding it does", async () => {
  render(<ProposalReview lineMonthly={{ Memberships: 5_000 }} onClose={() => {}} onChanged={() => {}} />);
  const bill = await screen.findByRole("listitem", { name: "Example Club" });
  expect(bill.textContent).toMatch(/Why: you paid Example Club \$120\.00 about once a year, most recently on/);
  expect(bill.textContent).toMatch(/Suggestion: plan it as a yearly bill on Memberships, due in March\. The budget then sets aside \$10\.00 a month/);
  const extra = screen.getByRole("listitem", { name: "December gifts" });
  expect(extra.textContent).toMatch(/Why: Gifts ran over its usual monthly amount in December 2024 \(\$180\.00 over\), December 2025 \(\$220\.00 over\)\./);
  expect(extra.textContent).toMatch(/Suggestion: add \$200\.00 to Gifts every December\. The usual monthly amount stays as it is\./);
  expect(screen.getByText(/looked through the spending you have already recorded for two patterns/)).toBeTruthy();
});

test("the lower-the-budget choice reads plainly, sits above Add, and explains itself behind a question mark", async () => {
  render(<ProposalReview lineMonthly={{ Memberships: 5_000 }} onClose={() => {}} onChanged={() => {}} />);
  const bill = await screen.findByRole("listitem", { name: "Example Club" });
  const box = within(bill).getByRole("checkbox", { name: LOWER });
  const add = within(bill).getByRole("button", { name: "Add this bill" });
  expect(box.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(bill.textContent).not.toMatch(/Take it out of the line/);
  expect(bill.textContent).toContain("Memberships every month: $50.00 now, $40.00 after.");
  const help = within(bill).getByRole("button", { name: "When to lower the monthly budget" });
  await userEvent.setup().hover(help);
  expect((await screen.findByText(/Untick it if Memberships also pays for other things every month/)).textContent).toMatch(/yearly membership/);
});

test("Add sends the choice: ticked lowers the line, unticked leaves it", async () => {
  const user = userEvent.setup();
  render(<ProposalReview lineMonthly={{ Memberships: 5_000 }} onClose={() => {}} onChanged={() => {}} />);
  const bill = await screen.findByRole("listitem", { name: "Example Club" });
  await user.click(within(bill).getByRole("checkbox", { name: LOWER }));
  expect(bill.textContent).toContain("Memberships every month: $50.00 now, $50.00 after.");
  await user.click(within(bill).getByRole("button", { name: "Add this bill" }));
  await waitFor(() => expect(added).toHaveLength(1));
  expect(added[0]).toMatchObject({ planningCategory: "Memberships", takeOutOfLine: false });
});

test("a share larger than the line leaves the line as it is and says why", async () => {
  render(<ProposalReview lineMonthly={{ Memberships: 500 }} onClose={() => {}} onChanged={() => {}} />);
  const bill = await screen.findByRole("listitem", { name: "Example Club" });
  const box = within(bill).getByRole("checkbox", { name: LOWER });
  expect(box.getAttribute("aria-checked")).toBe("false");
  expect(bill.textContent).toContain("Memberships budgets $5.00 a month, less than the bill's $10.00 share, so it stays as it is.");
});
