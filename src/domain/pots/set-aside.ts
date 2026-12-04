// src/domain/pots/set-aside.ts -- what every set-aside pot shares, whatever it is for.
//
// A set-aside pot is an account the user flags. Money lands in it (pay sent straight there, or a
// move from the user's own account), and leaves it (a payback to the user, or a payment made
// straight from the pot). A floor stays in the account. Each kind of pot (giving is the first)
// builds on these parts and keeps what is its own: what it aims at, and how it reads its rows.
// Pure; shared by the server and the screens.
import { classify } from "../dedup";
import type { Account, NormalizedTxn } from "../types";

/** How a row on the pot reads: pay in, set aside from an own account, a payback out, or paid straight from the pot. */
export type SetAsideRowKind = "pay" | "set_aside" | "payback" | "direct";

/** Ids of every flagged row, archived ones included. */
export function flaggedIds(accounts: Account[], isFlagged: (a: Account) => boolean): Set<string> {
  return new Set(accounts.filter(isFlagged).map((a) => a.id));
}

/** The live flagged account, or null. */
export function liveFlagged(accounts: Account[], isFlagged: (a: Account) => boolean): Account | null {
  return accounts.find((a) => isFlagged(a) && !a.archived) ?? null;
}

/**
 * Null off the pot or at zero. In: paired with an own account = set_aside, else pay. Out: a transfer = payback, else direct.
 * The inflow signal is the pair matcher's partner (transferPartnerAccountId), not classify(); the
 * outflow signal is classify() reading the row as a transfer.
 */
export function setAsideRowKind(t: NormalizedTxn, potIds: Set<string>, mapping: Record<string, string>): SetAsideRowKind | null {
  if (!potIds.has(t.accountId) || t.amountCents === 0) return null;
  if (t.amountCents > 0) return t.transferPartnerAccountId ? "set_aside" : "pay";
  return classify(t, mapping).kind === "transfer" ? "payback" : "direct";
}

/** Balance less the floor; null while the balance is unknown. */
export function availableCents(balanceCents: number | null, floorCents: number): number | null {
  return balanceCents === null ? null : balanceCents - floorCents;
}

export interface SetAsideSums { payCents: number; setAsideCents: number; paybackCents: number; directCents: number }

/** Sums over rows dated from..to (YYYY-MM-DD, both included); `skip` leaves a row out. Out amounts are positive. */
export function sumSetAside(
  rows: NormalizedTxn[], potIds: Set<string>, mapping: Record<string, string>, from: string, to: string,
  skip?: (t: NormalizedTxn) => boolean,
): SetAsideSums {
  const sums: SetAsideSums = { payCents: 0, setAsideCents: 0, paybackCents: 0, directCents: 0 };
  for (const t of rows) {
    const day = t.date.slice(0, 10);
    if (day < from || day > to) continue;
    if (skip?.(t)) continue;
    const kind = setAsideRowKind(t, potIds, mapping);
    if (kind === "pay") sums.payCents += t.amountCents;
    else if (kind === "set_aside") sums.setAsideCents += t.amountCents;
    else if (kind === "payback") sums.paybackCents += -t.amountCents;
    else if (kind === "direct") sums.directCents += -t.amountCents;
  }
  return sums;
}

/** What a pot aims at: an amount owed (giving) or a yearly cap (health). */
export type PotTarget = { type: "owed"; owedCents: number } | { type: "cap"; capCents: number | null };

export interface SetAsidePot {
  kind: string; name: string; on: boolean;
  accountIds: Set<string>; account: Account | null; floorCents: number;
  /** Giving: pay landing in the pot is income. Health: it is not (it left the paycheck before tax as a benefit). */
  depositsAreIncome: boolean;
  target: PotTarget;
}
