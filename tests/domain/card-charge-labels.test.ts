// Money out on a card is a purchase. A feed label or a card payment rule must not hide it as a transfer.
import { describe, expect, it } from "vitest";
import { classify } from "../../src/domain/dedup";
import { prepareTransactions, sortFeedRows } from "../../src/domain/pipeline";
import { NO_HEALTH_POT } from "../../src/domain/pots/health-pot";
import type { CategorizationRule } from "../../src/domain/rules";
import type { Account, NormalizedTxn } from "../../src/domain/types";

const account = (id: string, type: string): Account => ({
  id, name: id, type, institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me",
});
const accounts = [account("card", "credit"), account("checking", "depository")];
const row = (over: Partial<NormalizedTxn>): NormalizedTxn => ({
  sourceTransactionId: "charge", accountId: "card", date: "2026-03-04", amountCents: -4100, sourceCategory: null,
  merchant: "Example Club", payee: "Example Club", isTransfer: false, sourceUpdatedAt: null, ...over,
});
const rule = (over: Partial<CategorizationRule>): CategorizationRule =>
  ({ id: 1, priority: 100, payeeContains: "example", action: "categorize", ...over }) as CategorizationRule;
const prepare = (txn: NormalizedTxn, rules: CategorizationRule[] = [], mapping: Record<string, string> = {}) => {
  const [t] = prepareTransactions([txn], { rules, adjustments: [], accounts, mapping, health: NO_HEALTH_POT });
  return { category: t.sourceCategory, kind: classify(t, mapping).kind };
};

describe("a card charge the feed calls a transfer", () => {
  it("loses the label and waits for a category", () => {
    expect(prepare(row({ sourceCategory: "Transfer", isTransfer: true }))).toEqual({ category: null, kind: "expense" });
    expect(prepare(row({ sourceCategory: "Credit Card Payment" }))).toEqual({ category: null, kind: "expense" });
    expect(prepare(row({ sourceCategory: "Card bill" }), [], { "Card bill": "Credit Card Payment" })).toEqual({ category: null, kind: "expense" });
  });

  it("keeps a real category that came with the wrong transfer mark", () => {
    expect(prepare(row({ sourceCategory: "Dining", isTransfer: true }))).toEqual({ category: "Dining", kind: "expense" });
  });

  it("takes the category of a rule that matches it", () => {
    expect(prepare(row({ sourceCategory: "Transfer", isTransfer: true }), [rule({ toCategory: "Dues" })])).toEqual({ category: "Dues", kind: "expense" });
  });
});

it("passes over a card payment rule on a charge and uses the next rule", () => {
  const rules = [rule({ toCategory: "Credit Card Payment" }), rule({ id: 2, priority: 200, toCategory: "Travel" })];
  expect(prepare(row({}), rules)).toEqual({ category: "Travel", kind: "expense" });
});

it("still lets the user call a charge a transfer, by rule or by correction", () => {
  const byRule = [rule({ action: "transfer" })];
  expect(prepare(row({}), byRule).kind).toBe("transfer");
  // The screens prepare rows the server has already sorted.
  expect(prepare(sortFeedRows([row({})], { rules: byRule, accounts })[0], byRule).kind).toBe("transfer");
  const adjustments = [{ matchKind: "id" as const, sourceTransactionId: "charge", action: "transfer" as const }];
  const [t] = prepareTransactions([row({ sourceCategory: "Dining" })], { rules: [], adjustments, accounts, health: NO_HEALTH_POT });
  expect(classify(t, {}).kind).toBe("transfer");
});

it("still applies a correction made for the label the feed sent", () => {
  const adjustments = [{ matchKind: "category_amount" as const, matchCategory: "Transfer", matchAmountCents: -4100, action: "recategorize" as const, toCategory: "Gifts" }];
  const sent = sortFeedRows([row({ sourceCategory: "Transfer", isTransfer: true })], { rules: [], accounts });
  const [t] = prepareTransactions(sent, { rules: [], adjustments, accounts, health: NO_HEALTH_POT });
  expect(t.sourceCategory).toBe("Gifts");
});

it("leaves card payments alone on both sides", () => {
  const paid = { sourceCategory: "Credit Card Payment" };
  expect(prepare(row({ ...paid, accountId: "checking" })).kind).toBe("transfer");
  expect(prepare(row({ ...paid, amountCents: 4100 })).kind).toBe("transfer");
});
