// src/domain/pipeline.ts
//
// The one place the transaction-preparation order is defined, so the server
// (seedBudgetService) and the UI can't drift into applying these layers
// differently and producing two different budgets from the same rows.
import { isTransferCategory } from "./dedup";
import { applyRules, type CategorizationRule } from "./rules";
import { matchTransfers } from "./transfers";
import { isCardAccount } from "./runway";
import { classifySavings } from "./savings";
import { applyAdjustments, type TransactionAdjustment } from "./adjustments";
import type { Account, NormalizedTxn } from "./types";
import { applyHealthPot, healthFactsFor, type HealthInput } from "./pots/health-pot";

export interface PreparationInputs {
  rules: CategorizationRule[];
  adjustments: TransactionAdjustment[];
  /**
   * Needed by the pair matcher, which must know the cards, and by the saving
   * rule, which reads each account's savings destination.
   * Optional so older callers keep working: with no accounts nothing is
   * flagged, so nothing classifies as saving and behavior is exactly as before.
   */
  accounts?: Account[];
  /** The category mapping, so the wash rule knows a mapped return is a return. */
  mapping?: Record<string, string>;
  /** What the HSA pass needs. Required: a caller that cannot say what the HSA is cannot prepare rows. Tests pass NO_HEALTH_POT. */
  health: HealthInput;
}

/** For the callers the typecheck does not reach (scripts, tests): stop one that leaves the HSA out. */
function requireHealth(health: HealthInput | undefined, name: string): void {
  if (!health || !health.accountIds) throw new Error(`${name} needs the HSA input: pass what healthInput gives, or NO_HEALTH_POT in a test.`);
}

/**
 * The HSA pass, last: a correction rewrites the flags and the category, and the pass must read the
 * row as corrected. With no HSA account nothing is built and the corrected rows come back as they are.
 * The facts carry what a corrected row cannot show: each HSA row's category before the corrections,
 * and which HSA rows are a wash read with the real mapping (the caller may have passed none).
 */
function withHealth(beforeCorrections: NormalizedTxn[], corrected: NormalizedTxn[], health: HealthInput): NormalizedTxn[] {
  if (health.accountIds.size === 0) return corrected;
  return applyHealthPot(corrected, health, healthFactsFor(beforeCorrections, corrected, health));
}

/**
 * Rules, then transfer matching: the half of the preparation the server does before
 * it sends rows. Safe to run again on rows that have been through it.
 *
 * Money out on a card is a purchase, so a feed that labels one a transfer or a card
 * payment is wrong, and believing it hides the purchase from spending. The label is
 * set aside, and a rule that files into the card payment line is passed over (a rule on
 * a bank's name also matches a trip booked through that bank). The purchase then takes its next matching
 * rule, or waits in the review list. The user can still say a charge is a transfer,
 * such as a cash advance: a rule with the transfer action and a correction both stand.
 */
export function sortFeedRows(
  transactions: NormalizedTxn[],
  { rules, accounts = [], mapping = {} }: Omit<PreparationInputs, "adjustments" | "health">
): NormalizedTxn[] {
  const cards = new Set(accounts.filter(isCardAccount).map((a) => a.id));
  const isCharge = (t: NormalizedTxn) => t.amountCents < 0 && cards.has(t.accountId);
  const saysTransfer = (category: string | null | undefined) =>
    !!category && (category.trim().toLowerCase() === "transfer" || isTransferCategory(mapping[category] ?? category));

  const unlabeled = transactions.map((t) =>
    isCharge(t) && (t.isTransfer || saysTransfer(t.sourceCategory))
      ? { ...t, isTransfer: false, ...(saysTransfer(t.sourceCategory) ? { sourceCategory: null, droppedCategory: t.sourceCategory } : {}) }
      : t
  );
  const ruled = applyRules(unlabeled, rules, (t, rule) => rule.action === "categorize" && isCharge(t) && saysTransfer(rule.toCategory));
  return matchTransfers(ruled, accounts);
}

/**
 * Raw feed rows -> rows the rollups can trust.
 *
 * The order is the design:
 *
 *  1. RULES first. SimpleFIN rows arrive with no category at all, so nothing
 *     downstream can match on one until the rules have assigned it.
 *  2. TRANSFER pair-matching next. It needs the whole set in hand to find both
 *     legs, and it only adds flags, so a rule that already declared a transfer
 *     survives.
 *  3. SAVING next. It needs the matcher's pairings in hand to ask whether the
 *     money crossed into a savings destination, and it must run before
 *     adjustments so an explicit correction can still override it.
 *  4. ADJUSTMENTS next. These are the user's explicit corrections, so they beat
 *     the rules, the matcher and the saving rule -- which is what makes an
 *     adjustment a reliable escape hatch rather than one more voice in the
 *     argument.
 *  5. The HSA pass last (src/domain/pots/health-pot.ts). It only writes each
 *     row's role, and only when an account reads as the HSA's.
 *
 * Every layer is pure and non-mutating, so this is safe to run on each read.
 */
export function prepareTransactions(
  transactions: NormalizedTxn[],
  { rules, adjustments, accounts = [], mapping = {}, health }: PreparationInputs
): NormalizedTxn[] {
  requireHealth(health, "prepareTransactions");
  const beforeCorrections = classifySavings(sortFeedRows(transactions, { rules, accounts, mapping }), accounts, mapping);
  const corrected = applyAdjustments(beforeCorrections, adjustments);
  return withHealth(beforeCorrections, corrected, health);
}

/**
 * For rows from GET /transactions, which the server has already run through the
 * rules and the pair matcher: the remaining two layers, in the same order.
 *
 * Budget, Charts, Wish List, Acquisition and Scenario compare used to call
 * applyAdjustments alone, so the saving step never ran there and brokerage
 * sweep noise still read as spending.
 */
export function prepareForRollup(
  transactions: NormalizedTxn[],
  adjustments: TransactionAdjustment[],
  accounts: Account[],
  mapping: Record<string, string>,
  health: HealthInput
): NormalizedTxn[] {
  requireHealth(health, "prepareForRollup");
  const beforeCorrections = classifySavings(transactions, accounts, mapping);
  const corrected = applyAdjustments(beforeCorrections, adjustments);
  return withHealth(beforeCorrections, corrected, health);
}
