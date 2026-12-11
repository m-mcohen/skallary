// tests/domain/pot-seam-pin.test.ts -- pins the charity pot's figures on the sample household, so
// moving the parts every set-aside pot shares into their own module cannot move one figure.
// The snapshot was written before the move and is never updated to make a change pass.
// Every value is invented: the sample household plus one payback pair added here.
//
// The default sample no longer has a charity account (it gives from checking and a card), so
// this pin adds one back, here only: a pot account that receives each paycheck's set-aside and
// pays the gifts, the way a household with a pot account looks. The snapshot was rewritten once,
// when the sample's data changed on purpose (two years, price drift, no pot account), and is
// pinned again from there.
import { describe, expect, test } from "vitest";
import { demoAccounts, demoCharityPot, demoTransactions } from "../demo";
import { prepareTransactions } from "../../src/domain/pipeline";
import { NO_HEALTH_POT } from "../../src/domain/pots/health-pot";
import { rollupMonthly } from "../../src/domain/rollups";
import { classify } from "../../src/domain/dedup";
import {
  maaserFiguresOf, maaserLedger, maaserLedgerView, maaserPotAccount, maaserRole, potAccountIds, potRowKind,
} from "../../src/domain/maaser-pot";
import type { CharityPot } from "../../src/domain/charity-pot";
import type { MaaserMark } from "../../src/domain/maaser-marks";
import type { Account, NormalizedTxn } from "../../src/domain/types";

const potAccountId = "pin-charity-savings";
const checkingId = "demo-checking";
const accounts: Account[] = [
  ...demoAccounts(),
  { id: potAccountId, name: "Pin Charity Savings ...0505", type: "depository", institution: "Pin Example Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me", maaserPot: true },
];
const mapping: Record<string, string> = {};

// The sample pot only receives transfers and pays gifts. This pair adds a payback: money moved
// out of the pot back to checking on the last sample day, with no category and no flags.
const setAside = (t: NormalizedTxn, leg: "out" | "in"): NormalizedTxn => ({
  ...t, sourceTransactionId: `pin-set-aside-${leg}-${t.sourceTransactionId}`, accountId: leg === "out" ? checkingId : potAccountId,
  amountCents: (leg === "out" ? -1 : 1) * (t.amountCents * 5) / 100, sourceCategory: "Transfer", merchant: "Set aside for Charity", isTransfer: true,
  description: "Set aside for Charity", memo: "SET ASIDE FOR CHARITY", payee: "Set aside for Charity",
});
const raw = demoTransactions().flatMap((t): NormalizedTxn[] => {
  // Gifts are paid from the pot account; each paycheck sets 5 percent aside into it.
  if (t.sourceCategory === "Charity") return [{ ...t, accountId: potAccountId }];
  if (t.sourceCategory === "Paychecks") return [t, setAside(t, "out"), setAside(t, "in")];
  return [t];
});
const lastDay = raw.reduce((max, t) => (t.date > max ? t.date : max), "").slice(0, 10);
const firstDay = raw.reduce((min, t) => (t.date < min ? t.date : min), "9999").slice(0, 10);
const PAYBACK_CENTS = 4321;
const extra = (id: string, accountId: string, amountCents: number): NormalizedTxn => ({
  sourceTransactionId: id, accountId, date: lastDay, amountCents, sourceCategory: null, merchant: null, isTransfer: false, sourceUpdatedAt: null,
});
const prepared = prepareTransactions(
  [...raw, extra("pin-payback-out", potAccountId, -PAYBACK_CENTS), extra("pin-payback-in", checkingId, PAYBACK_CENTS)],
  { rules: [], adjustments: [], accounts, mapping, health: NO_HEALTH_POT },
);
const potIds = potAccountIds(accounts);

const percentPot = demoCharityPot();
const pots: [string, CharityPot][] = [
  ["percent", percentPot],
  ["monthly", { ...percentPot, kind: "monthly", fixedCents: 20000, fixedFrom: null }],
  ["yearly", { ...percentPot, kind: "yearly", fixedCents: 240000, fixedFrom: null }],
];

const firstCharityOnPot = prepared.find((t) => t.accountId === potAccountId && t.sourceCategory === "Charity")!;
const firstIncome = prepared.find((t) => classify(t, mapping).kind === "income")!;
const markSets: [string, MaaserMark[]][] = [
  ["no marks", []],
  ["two marks", [
    { sourceTransactionId: firstCharityOnPot.sourceTransactionId, kind: "not_maaser", countedCents: null, updatedAt: "2026-10-31T00:00:00Z" },
    { sourceTransactionId: firstIncome.sourceTransactionId, kind: "income", countedCents: 10000, updatedAt: "2026-10-31T00:00:00Z" },
  ]],
];

/** The same accounts with a balance on the pot, so the view's balance less the floor is pinned too. */
const accountsWithBalance = accounts.map((a) => (a.id === potAccountId ? { ...a, balanceCents: 50000, balanceDate: lastDay } : a));

const ledgerInput = (pot: CharityPot | undefined, marks: MaaserMark[]) => ({
  prepared, accounts, mapping, marks, maaserRate: 0.05,
  ...(pot !== undefined ? { pot } : {}),
  from: firstDay, to: lastDay, availableCents: 30000,
});

describe("the pin rows", () => {
  test("the added pair is read as a payback from the pot", () => {
    const out = prepared.find((t) => t.sourceTransactionId === "pin-payback-out")!;
    expect(out.isTransfer).toBe(true);
    expect(out.transferPartnerAccountId).toBe(checkingId);
    expect(potRowKind(out, potIds, mapping)).toBe("payback");
    expect(maaserLedger(ledgerInput(percentPot, [])).reimbursedCents).toBeGreaterThanOrEqual(PAYBACK_CENTS);
  });
  test("the marks sit on the rows they are meant for", () => {
    expect(firstCharityOnPot.accountId).toBe(potAccountId);
    expect(firstIncome.amountCents).toBeGreaterThan(0);
  });
});

describe("the charity pot's figures on the sample household", () => {
  test("the pot account and how its rows read", () => {
    expect({
      potAccountIds: [...potIds].sort(),
      potAccount: maaserPotAccount(accounts)?.id,
      potRowKinds: prepared.filter((t) => t.accountId === potAccountId).map((t) => [t.sourceTransactionId, potRowKind(t, potIds, mapping)]),
    }).toMatchSnapshot();
  });

  test("the monthly rollups", () => {
    expect(rollupMonthly(prepared, accounts, mapping)).toMatchSnapshot();
  });

  for (const [markName, marks] of markSets) {
    test(`the ledger with no pot passed, ${markName}`, () => {
      expect(maaserLedger(ledgerInput(undefined, marks))).toMatchSnapshot();
    });

    for (const [potName, pot] of pots) {
      test(`${potName} pot, ${markName}`, () => {
        const byId = new Map(marks.map((m) => [m.sourceTransactionId, m]));
        const figures = prepared
          .map((t) => [t.sourceTransactionId, maaserFiguresOf(t, accounts, mapping, byId.get(t.sourceTransactionId), pot)] as const)
          .filter(([, f]) => f.length > 0);
        const roles = prepared
          .map((t) => [t.sourceTransactionId, maaserRole(t, accounts, mapping, pot)] as const)
          .filter(([, r]) => r !== null);
        const { availableCents: _unused, ...viewInput } = ledgerInput(pot, marks);
        void _unused;
        expect({
          figures,
          roles,
          ledger: maaserLedger(ledgerInput(pot, marks)),
          view: maaserLedgerView({ ...viewInput, floorCents: 10000 }),
          viewWithBalance: maaserLedgerView({ ...viewInput, accounts: accountsWithBalance, floorCents: 10000 }),
        }).toMatchSnapshot();
      });
    }
  }
});
