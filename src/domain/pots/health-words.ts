// src/domain/pots/health-words.ts -- the HSA's words that both the screens and `skl hsa` print: the
// confirmation before switching it on, and the ledger's lines. Kept here, apart from the React files,
// so the command line reads the very same sentences the screens show.
import { formatCents } from "../money";
import { formatPeriodLabel, formatShortDate } from "../period";
import type { HealthLedger } from "./health-pot";

/** The confirmation's sentences, in order: every figure that can move when the HSA is switched on. */
export function switchOnSentences(accountName: string, shareOfPayPotName: string | null | undefined): string[] {
  return [
    `Deposits into ${accountName} will be read as money set aside in your HSA, not as income, saving or spending.`,
    "If any of them were counted as income or as saving until now, your income totals and your saving totals will go down by those amounts.",
    ...(shareOfPayPotName ? [`What ${shareOfPayPotName} owes is a share of your income, so it will go down with it.`] : []),
    "Your paycheck benefit and your salary figures do not change.",
  ];
}

export interface HealthLedgerWords {
  /** Shown above the lines in the destructive color when this year's deposits are over the limit. */
  over: string | null;
  /** Shown above the lines when no limit is typed for the year. */
  noLimit: string | null;
  /** The ledger's lines, in order, each a label and its value. */
  lines: [string, string][];
}

/** The ledger's words. `today` picks the short date form (the year shows only outside this year). */
export function healthLedgerWords(l: HealthLedger, today?: string): HealthLedgerWords {
  const balance = l.account === null
    ? "Choose the HSA's account in Settings to see its balance."
    : l.balanceCents === null
      ? "No balance from the bank yet."
      : `${formatCents(l.balanceCents)}${l.balanceDate ? ` as of ${formatShortDate(l.balanceDate, today)}` : ""}`;
  const lines: [string, string][] = [["In the HSA now", balance], ["Put in this year", formatCents(l.depositsCents)]];
  const isOver = l.limitCents !== null && l.overCents !== null && l.overCents > 0;
  if (l.limitCents !== null) {
    lines.push([`Your limit for ${l.year}`, formatCents(l.limitCents)]);
    if (isOver) lines.push(["Over your limit", formatCents(l.overCents!)]);
    else lines.push(["Room left", formatCents(l.roomCents ?? 0)]);
  }
  lines.push(
    [`Medical spending since ${formatPeriodLabel(l.since.slice(0, 7))}`, formatCents(l.medicalCents)],
    ["Paid back to you", formatCents(l.paidBackCents)],
    l.notYetPaidBackCents < 0 ? ["Paid back ahead", formatCents(-l.notYetPaidBackCents)] : ["Not yet paid back", formatCents(l.notYetPaidBackCents)],
    ["Paid straight from the HSA", formatCents(l.paidStraightCents)],
  );
  return {
    over: isOver ? `Deposits this year are ${formatCents(l.overCents!)} over your limit of ${formatCents(l.limitCents!)}.` : null,
    noLimit: l.limitCents === null ? `Type your limit for ${l.year} to see how much room is left.` : null,
    lines,
  };
}
