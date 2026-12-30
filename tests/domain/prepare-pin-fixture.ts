// tests/domain/prepare-pin-fixture.ts
//
// Invented rows shared by the two pins written before the HSA pass went into the prepare functions:
// tests/domain/prepare-callers-pin.test.ts and tests/domain/flag-readers-pin.test.ts. Every value is
// made up. They cover a matched transfer, a crossing into a savings destination, a same-day wash, a
// mapped return, income, interest, a card payment, rule-filed and unfiled rows, one adjustment of
// each action, and the repeating rows the recurring and yearly-suggestion readers look at.
import type { Account, NormalizedTxn } from "../../src/domain/types";
import type { CategorizationRule } from "../../src/domain/rules";
import type { TransactionAdjustment } from "../../src/domain/adjustments";
import type { YearlyBill } from "../../src/domain/yearly-costs";

export const PIN_TODAY = "2026-06-30";

function account(id: string, extra: Partial<Account> = {}): Account {
  return { id, name: `Toy ${id}`, type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me", ...extra };
}

export const pinAccounts: Account[] = [
  account("chk"),
  account("card", { type: "credit" }),
  account("brk", { type: "investment", savingsDestination: "Investing" }),
  account("sav"),
];

export const pinMapping: Record<string, string> = { "Bank Credit": "Interest", "Streaming": "Subscriptions" };

function row(id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null, extra: Partial<NormalizedTxn> = {}): NormalizedTxn {
  return { sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: null, payee: null, memo: null, isTransfer: false, sourceUpdatedAt: null, ...extra };
}

const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];

export function pinRows(): NormalizedTxn[] {
  return [
    // A matched transfer between two of the household's own accounts.
    row("move-out", "chk", "2026-02-03", -50000, "Transfer"),
    row("move-in", "sav", "2026-02-03", 50000, "Transfer"),
    // A crossing into the savings destination, with no category (a saving bucket and no category).
    row("cross-out", "chk", "2026-03-02", -100000, null),
    row("cross-in", "brk", "2026-03-02", 100000, null),
    // A same-day wash on the card, with no category.
    row("wash-in", "card", "2026-03-09", 300, null),
    row("wash-out", "card", "2026-03-09", -300, null),
    // A mapped return spent the same day: only the move it paid for is washed.
    row("ret-in", "sav", "2026-04-30", 130, "Bank Credit"),
    row("ret-out", "sav", "2026-04-30", -130, null),
    // Income and interest.
    ...months.map((m, i) => row(`pay-${i}`, "chk", `${m}-15`, 300000, "Paychecks", { payee: "Toy Employer" })),
    row("int-1", "sav", "2026-05-31", 45, "Interest"),
    // A card payment, matched with its other leg.
    row("ccp-out", "chk", "2026-04-20", -80000, "Credit Card Payment"),
    row("ccp-in", "card", "2026-04-21", 80000, "Credit Card Payment"),
    // Rule-filed rows (a memo rule files them) and unfiled rows.
    row("gro-1", "card", "2026-01-11", -6400, null, { memo: "TOY GROCER 11" }),
    row("gro-2", "card", "2026-02-11", -7100, null, { memo: "TOY GROCER 12" }),
    row("plain-1", "card", "2026-05-02", -2200, null, { payee: "Corner Shop" }),
    // A transfer with no category: the pair matcher flags it.
    row("nocat-out", "chk", "2026-05-20", -7000, null),
    row("nocat-in", "sav", "2026-05-20", 7000, null),
    // One adjustment of each action.
    row("adj-ex", "card", "2026-02-25", -999, "Shopping", { payee: "Junk Row" }),
    row("adj-tr", "chk", "2026-03-25", -25000, "Gifts", { payee: "Toy Relative" }),
    row("adj-re", "card", "2026-04-25", -4500, "Shopping", { payee: "Toy Hardware" }),
    // A monthly series, under a mapped name.
    ...months.map((m, i) => row(`stream-${i}`, "card", `${m}-07`, -1599, "Streaming", { payee: "Toy Stream" })),
    // A quarterly series.
    ...["2025-09-05", "2025-12-05", "2026-03-05", "2026-06-05"].map((d, i) => row(`water-${i}`, "chk", d, -9000, "Utilities", { payee: "Toy Water" })),
    // A pair of charges a year apart.
    row("auto-1", "card", "2025-04-10", -12000, "Insurance", { payee: "Toy Auto Club" }),
    row("auto-2", "card", "2026-04-10", -12000, "Insurance", { payee: "Toy Auto Club" }),
    // A repeating row with no category.
    ...months.map((m, i) => row(`myst-${i}`, "card", `${m}-19`, -2000, null, { payee: "Toy Mystery" })),
    // A repeating row filed under Investing, with no other leg.
    ...months.map((m, i) => row(`robo-${i}`, "chk", `${m}-22`, -5000, "Investing", { payee: "Toy Robo Saver" })),
    // A same-amount pair a year apart filed under Investing (no suggestion today: not a spending line).
    row("robo-y1", "chk", "2025-05-12", -24000, "Investing", { payee: "Toy Yearly Saver" }),
    row("robo-y2", "chk", "2026-05-12", -24000, "Investing", { payee: "Toy Yearly Saver" }),
  ];
}

export const pinRules: CategorizationRule[] = [
  { id: 1, priority: 1, memoContains: "TOY GROCER", action: "categorize", toCategory: "Groceries" },
];

export const pinAdjustments: TransactionAdjustment[] = [
  { matchKind: "id", sourceTransactionId: "adj-ex", action: "exclude" },
  { matchKind: "id", sourceTransactionId: "adj-tr", action: "transfer" },
  { matchKind: "id", sourceTransactionId: "adj-re", action: "recategorize", toCategory: "Home" },
];

/** Two yearly bills: one a charge matches, one nothing matches. */
export const pinBills: YearlyBill[] = [
  { id: 1, planningCategory: "Insurance", label: "Auto club", payeeKey: "toy auto club", accountId: null, amountCents: 12000, months: ["04"], createdAt: "2025-01-05", archivedAt: null },
  { id: 2, planningCategory: "Fitness", label: "Gym", payeeKey: "toy gym", accountId: null, amountCents: 30000, months: ["05"], createdAt: "2025-01-05", archivedAt: null },
];
