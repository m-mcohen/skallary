// A gift on a card, and the charity pot paying the user back for the same amount within days.
// The card purchase must stay a gift: pairing it with the payback's deposit hid it from the pot.
import { describe, expect, it } from "vitest";
import { maaserLedger } from "../../src/domain/maaser-pot";
import { prepareTransactions } from "../../src/domain/pipeline";
import { NO_HEALTH_POT } from "../../src/domain/pots/health-pot";
import { matchTransfers } from "../../src/domain/transfers";
import type { Account, NormalizedTxn } from "../../src/domain/types";

const account = (id: string, type: string, over: Partial<Account> = {}): Account => ({
  id, name: id, type, institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me", ...over,
});
const accounts = [
  account("card", "credit"), account("checking", "depository"), account("joint", "depository"),
  account("pot", "depository", { maaserPot: true }),
];
const row = (id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null = null): NormalizedTxn => ({
  sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null,
});
const isTransfer = (rows: NormalizedTxn[], id: string) => rows.find((t) => t.sourceTransactionId === id)!.isTransfer;

describe("a card gift the pot pays back", () => {
  it("counts as given and as paid back, even when all three rows share a day", () => {
    const rows = [
      row("gift", "card", "2026-03-04", -7700, "Charity"),
      row("pot-out", "pot", "2026-03-04", -7700),
      row("checking-in", "checking", "2026-03-04", 7700),
    ];
    const ledger = maaserLedger({
      prepared: prepareTransactions(rows, { rules: [], adjustments: [], accounts, health: NO_HEALTH_POT }), accounts, mapping: {}, marks: [],
      maaserRate: 0.1, from: "2026-01-01", to: "2026-12-31", availableCents: null,
    });
    expect(ledger).toMatchObject({ givenFromCardsCents: 7700, reimbursedCents: 7700, givenFromPotCents: 0, potOwesYouCents: 0 });
  });

  it("stays a gift when the matcher runs again on matched rows, as the screens do", () => {
    const once = matchTransfers([row("gift", "card", "2026-03-04", -7700, "Charity"), row("checking-in", "checking", "2026-03-05", 7700)], accounts);
    expect(isTransfer(once, "gift")).toBe(false);
    expect(isTransfer(prepareTransactions(once, { rules: [], adjustments: [], accounts, health: NO_HEALTH_POT }), "gift")).toBe(false);
  });
});

it("settles a same-day pair before an equal payment from another account the day before", () => {
  const matched = matchTransfers(
    [row("bill", "joint", "2026-03-03", -4400), row("pot-out", "pot", "2026-03-04", -4400), row("checking-in", "checking", "2026-03-04", 4400)],
    accounts,
  );
  expect(isTransfer(matched, "pot-out")).toBe(true);
  expect(isTransfer(matched, "bill")).toBe(false);
});
