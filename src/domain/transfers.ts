// src/domain/transfers.ts
//
// Transfer detection by pair matching.
//
// SimpleFIN carries no transfer flag, and Monarch's was actively wrong -- it
// flagged a rent Zelle payment as a Transfer, which quietly removed it
// from spending. Pair matching gets that case right by construction: a payment
// to a landlord has no matching leg in another of the user's own accounts, so it stays
// spend. Only money that leaves one tracked account and lands in another is a
// transfer.
import { isCardAccount } from "./runway";
import type { Account, NormalizedTxn } from "./types";

/**
 * How many days apart the two legs of a transfer may post. Internal moves
 * usually settle same-day or next-day; three days covers a weekend without
 * making unrelated equal amounts look like a pair.
 */
export const TRANSFER_WINDOW_DAYS = 3;

const DAY_MS = 86_400_000;

function daysApart(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
}

/**
 * Returns a new array with both legs of each detected transfer flagged.
 *
 * Only ever ADDS flags: a transfer already declared by a user rule or an app
 * adjustment stays declared, even with no visible counterpart. Never mutates
 * the input.
 *
 * `accounts` says which accounts are cards. Money out on a card is a purchase, so
 * it is never the sending leg: without this, a card gift and the equal deposit
 * that pays the user back for it read as one move, and the gift disappears.
 * Pass the accounts whenever raw rows are matched.
 */
export function matchTransfers(transactions: NormalizedTxn[], accounts: Account[] = []): NormalizedTxn[] {
  const cards = new Set(accounts.filter(isCardAccount).map((a) => a.id));
  const outflows = transactions.filter((t) => t.amountCents < 0 && !cards.has(t.accountId));
  const inflows = transactions.filter((t) => t.amountCents > 0);

  const matched = new Set<string>();
  const claimedInflows = new Set<string>();
  const partnerAccount = new Map<string, string>();

  // Nearest days first across every row, not row by row: otherwise an earlier payment
  // could claim a deposit whose real other half posted the same day.
  for (let days = 0; days <= TRANSFER_WINDOW_DAYS; days++) {
    for (const out of outflows) {
      if (matched.has(out.sourceTransactionId)) continue;
      const inflow = inflows.find(
        (t) =>
          t.amountCents === -out.amountCents &&
          !claimedInflows.has(t.sourceTransactionId) &&
          // Both legs of a real transfer sit in DIFFERENT accounts; two opposite
          // rows in one account are a refund or a correction, not a move.
          t.accountId !== out.accountId &&
          daysApart(out.date, t.date) === days
      );
      if (!inflow) continue;

      matched.add(out.sourceTransactionId);
      matched.add(inflow.sourceTransactionId);
      claimedInflows.add(inflow.sourceTransactionId);
      // Remember WHO each leg was paired with. The saving rule asks whether the
      // money crossed into a savings destination, which is a question about the
      // partner's account, not this row's.
      partnerAccount.set(out.sourceTransactionId, inflow.accountId);
      partnerAccount.set(inflow.sourceTransactionId, out.accountId);
    }
  }

  return transactions.map((t) => {
    const partner = partnerAccount.get(t.sourceTransactionId);
    if (!matched.has(t.sourceTransactionId)) return t;
    return {
      ...t,
      isTransfer: true,
      ...(partner ? { transferPartnerAccountId: partner } : {}),
    };
  });
}
