// @vitest-environment jsdom
// tests/ui/TransactionsHealthMark.test.tsx -- the per-row HSA switch on Transactions: mark, reload,
// clear; the column with the charity pot off; and the rows that never carry it. Values invented.
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TransactionsSection from "../../src/ui/TransactionsSection";
import type { Period } from "../../src/domain/period";
import type { CharityPot } from "../../src/domain/charity-pot";
import type { HealthMark } from "../../src/domain/pots/health-pot";
import type { HealthPotState } from "../../src/ui/lib/db-pots";
import type { Account, NormalizedTxn } from "../../src/domain/types";

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = RO;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
});
afterEach(() => cleanup());

const ALL_TIME: Period = { preset: "all", from: null, to: null };
const charity: Pick<CharityPot, "on" | "name" | "kind" | "counts"> = { on: true, name: "Charity", kind: "percent", counts: { me: true, partner: true, joint: true } };
const acct = (id: string, extra: Partial<Account> = {}): Account =>
  ({ id, name: `Toy ${id}`, type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me", ...extra });
// The accounts as the server sends them: the HSA's stamped, and the giving account with the stored
// charity flag stamped (and maaserPot cleared while the charity pot is off).
const accounts = (charityOn: boolean): Account[] => [
  acct("card", { type: "credit" }),
  acct("hsa", { healthPot: true, healthPotCurrent: true, healthPotCategories: ["Medical", "Dental"] }),
  acct("give", { maaserPot: charityOn, healthPotCharityAccount: true }),
];
const row = (id: string, accountId: string, amountCents: number, sourceCategory: string, payee: string): NormalizedTxn =>
  ({ sourceTransactionId: id, accountId, date: "2026-08-20", amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null, payee }) as NormalizedTxn;
const HSA_ON: HealthPotState = { pot: { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"] }, accountId: "hsa", accountProblem: null, earlierAccountIds: [], limits: [] };

function layer(opts: { charity: typeof charity | null; hsa: HealthPotState | null; txns: NormalizedTxn[]; marks?: () => HealthMark[] }) {
  return {
    loadDb: async () => ({ base: "" }),
    getTransactions: async () => opts.txns,
    getAccounts: async () => accounts(opts.charity?.on === true),
    getRules: async () => [],
    getAdjustments: async () => [],
    getCategoryMappings: async () => ({ Medical: "Medical", Charity: "Charity", Groceries: "Groceries" }),
    getCategories: async () => ["Medical", "Charity", "Groceries"],
    getRecentCategorizations: async () => [],
    getNotes: async () => [],
    getMaaserMarks: async () => [],
    getCharityPot: async () => opts.charity,
    saveMaaserMark: vi.fn(async () => {}),
    deleteMaaserMark: vi.fn(async () => {}),
    getHealthPot: async () => opts.hsa ?? { pot: null, accountId: null, accountProblem: null, earlierAccountIds: [], limits: [] },
    getHealthMarks: async () => opts.marks?.() ?? [],
    saveHealthMark: vi.fn(async () => {}),
    deleteHealthMark: vi.fn(async () => {}),
  };
}
const headings = () => screen.getAllByRole("columnheader").map((h) => (h.textContent ?? "").trim());
const switchOn = (name = "Counts toward HSA") => screen.queryAllByRole("switch", { name });

test("mark, reload, clear", async () => {
  let marks: HealthMark[] = [];
  const l = layer({ charity: null, hsa: HSA_ON, txns: [row("m1", "card", -6000, "Medical", "Toy Clinic")], marks: () => marks });
  l.saveHealthMark = vi.fn(async (id: string) => { marks = [{ sourceTransactionId: id, kind: "not_hsa", updatedAt: "2026-08-21T00:00:00Z" }]; });
  l.deleteHealthMark = vi.fn(async () => { marks = []; });
  render(<TransactionsSection period={ALL_TIME} dataLayer={l} />);
  await screen.findByText("Toy Clinic");
  const sw = await waitFor(() => { const s = switchOn(); expect(s).toHaveLength(1); return s[0]; });
  expect(sw.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(sw);
  await waitFor(() => expect(l.saveHealthMark).toHaveBeenCalledWith("m1"));
  // The reload: the switch is still on the row, off.
  await waitFor(() => expect(switchOn()[0]?.getAttribute("aria-checked")).toBe("false"));
  fireEvent.click(switchOn()[0]);
  await waitFor(() => expect(l.deleteHealthMark).toHaveBeenCalledWith("m1"));
  await waitFor(() => expect(switchOn()[0]?.getAttribute("aria-checked")).toBe("true"));
});

test("the HSA column shows with the charity pot off, and hides with both off", async () => {
  render(<TransactionsSection period={ALL_TIME} dataLayer={layer({ charity: null, hsa: HSA_ON, txns: [row("m1", "card", -6000, "Medical", "Toy Clinic")] })} />);
  await screen.findByText("Toy Clinic");
  await waitFor(() => expect(headings()).toContain("HSA"));
  expect(switchOn()).toHaveLength(1);
  cleanup();
  render(<TransactionsSection period={ALL_TIME} dataLayer={layer({ charity: { ...charity, on: false }, hsa: null, txns: [row("m1", "card", -6000, "Medical", "Toy Clinic")] })} />);
  await screen.findByText("Toy Clinic");
  expect(headings()).not.toContain("HSA");
  expect(switchOn()).toHaveLength(0);
});

test("with both on: one heading, a charity row keeps its cell, and no row shows both", async () => {
  const txns = [
    row("m1", "card", -6000, "Medical", "Toy Clinic"),
    row("gm", "give", -3000, "Medical", "Toy Giving Clinic"),
    row("gc", "card", -2000, "Charity", "Toy Food Bank"),
  ];
  render(<TransactionsSection period={ALL_TIME} dataLayer={layer({ charity, hsa: HSA_ON, txns })} />);
  await screen.findByText("Toy Clinic");
  await waitFor(() => expect(headings()).toContain("Charity and HSA"));
  // Only the card's Medical row carries the HSA switch: the giving account's Medical row has no role,
  // and a Charity row cannot be medical spending.
  expect(switchOn()).toHaveLength(1);
  expect(screen.getAllByTestId("pot-mark-cell").length).toBeGreaterThan(0);
});

test("charity pot off: a Medical row on the giving account shows no HSA switch; on the card it does", async () => {
  const txns = [row("m1", "card", -6000, "Medical", "Toy Clinic"), row("gm", "give", -3000, "Medical", "Toy Giving Clinic")];
  render(<TransactionsSection period={ALL_TIME} dataLayer={layer({ charity: { ...charity, on: false }, hsa: HSA_ON, txns })} />);
  await screen.findByText("Toy Giving Clinic");
  await waitFor(() => expect(switchOn()).toHaveLength(1));
});
