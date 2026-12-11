// src/domain/recurring-candidates.ts
//
// "Add a recurring charge", "From my spending": the payees from the last 12 months that could
// be a recurring charge and are not part of one yet. The test is the one Transactions uses for
// its repeat button (isBillCandidate, isRecurringTxn), so a payee listed here is one the user
// could mark there, and choosing it saves the same choice "Mark as recurring" saves.
//
// One row per payee and account: the name as Transactions' Mark dialog names it, the most
// recent amount, how often it was paid in the last 12 months, and the app's guess at how often
// it repeats. Most recently paid first.
//
// Pure: today is a parameter.
import { merchantOf, type RenameMap } from "./merchants";
import { isBillCandidate, isRecurringTxn, type Cadence, type RecurringSeries } from "./recurring";
import { guessCadence } from "./recurring-choices";
import { ruleKeyFor } from "./rules";
import type { NormalizedTxn } from "./types";

export interface SpendingCandidate {
  /** The merchant key (rules.ts ruleKeyFor), as a recurring choice stores it. */
  payeeKey: string;
  accountId: string;
  /** The name as the newest payment shows it, as Transactions' Mark as recurring names it. */
  label: string;
  /** The name the Merchant column shows (renames applied), for the search. */
  shownName: string;
  /** The newest payment's amount, positive cents. */
  amountCents: number;
  /** YYYY-MM-DD of the newest payment. */
  lastPaid: string;
  /** Payments in the last 12 months. */
  timesInYear: number;
  /** The rhythm all of this payee's payments on the account suggest; null when they suggest none. */
  guess: Cadence | null;
}

/** The day one year before `today` (Feb 29 falls back to Feb 28). Payments after it are "in the last 12 months". */
export function yearBefore(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${y - 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

export function spendingCandidates(
  txns: NormalizedTxn[],
  mapping: Record<string, string>,
  series: RecurringSeries[],
  today: string,
  renames: RenameMap
): SpendingCandidate[] {
  const from = yearBefore(today);
  const all = new Map<string, NormalizedTxn[]>();
  for (const t of txns) {
    if (!isBillCandidate(t, mapping)) continue;
    const id = `${t.accountId}|${ruleKeyFor(t)}`;
    const rows = all.get(id);
    if (rows) rows.push(t);
    else all.set(id, [t]);
  }
  const out: SpendingCandidate[] = [];
  for (const rows of all.values()) {
    const recent = rows.filter((t) => t.date > from && t.date <= today);
    if (recent.length === 0) continue;
    // Already part of a recurring charge: nothing to add.
    if (isRecurringTxn(series, recent[0])) continue;
    const newest = [...recent].sort((a, b) => b.date.localeCompare(a.date) || b.sourceTransactionId.localeCompare(a.sourceTransactionId))[0];
    const key = ruleKeyFor(newest);
    out.push({
      payeeKey: key,
      accountId: newest.accountId,
      label: newest.payee ?? newest.merchant ?? key,
      shownName: merchantOf(newest, renames),
      amountCents: Math.abs(newest.amountCents),
      lastPaid: newest.date,
      timesInYear: recent.length,
      guess: guessCadence(rows.map((t) => t.date)),
    });
  }
  return out.sort((a, b) => b.lastPaid.localeCompare(a.lastPaid) || a.label.localeCompare(b.label));
}

/** Whether a row answers the search box: its name or its shown name contains the words typed, any capitals. */
export function matchesSearch(c: Pick<SpendingCandidate, "label" | "shownName">, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return c.label.toLowerCase().includes(q) || c.shownName.toLowerCase().includes(q);
}
