// tests/domain/pots/set-aside.test.ts -- what every set-aside pot shares: the flagged account, how a
// row on it reads, the balance less the floor, and the sums. Invented accounts and amounts.
import { describe, expect, test } from "vitest";
import { availableCents, flaggedIds, liveFlagged, setAsideRowKind, sumSetAside } from "../../../src/domain/pots/set-aside";
import { givingSetAsidePot } from "../../../src/domain/maaser-pot";
import type { CharityPot } from "../../../src/domain/charity-pot";
import type { Account, NormalizedTxn } from "../../../src/domain/types";

const CHK: Account = { id: "chk", name: "Checking", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" };
const POT: Account = { ...CHK, id: "pot", name: "Set aside", includeInSpend: false, maaserPot: true };
const isPot = (a: Account) => a.maaserPot === true;
let n = 0;
const row = (accountId: string, date: string, amountCents: number, over: Partial<NormalizedTxn> = {}): NormalizedTxn => ({
  sourceTransactionId: `s${++n}`, accountId, date, amountCents, sourceCategory: null, merchant: null, isTransfer: false, sourceUpdatedAt: null, ...over,
});

const ids = new Set(["pot"]);
const setAside = row("pot", "2026-03-02", 15000, { isTransfer: true, transferPartnerAccountId: "chk" });
const pay = row("pot", "2026-03-15", 15000);
const payback = row("pot", "2026-03-20", -3000, { isTransfer: true });
const direct = row("pot", "2026-03-22", -2500);

describe("setAsideRowKind", () => {
  test("in from an own account is set aside; in from elsewhere is pay", () => {
    expect(setAsideRowKind(setAside, ids, {})).toBe("set_aside");
    expect(setAsideRowKind(pay, ids, {})).toBe("pay");
  });
  test("out as a transfer is a payback; any other out is paid straight from the pot", () => {
    expect(setAsideRowKind(payback, ids, {})).toBe("payback");
    expect(setAsideRowKind(direct, ids, {})).toBe("direct");
  });
  test("a row off the pot, or with no amount, is null", () => {
    expect(setAsideRowKind(row("chk", "2026-03-02", -15000), ids, {})).toBeNull();
    expect(setAsideRowKind(row("pot", "2026-03-02", 0), ids, {})).toBeNull();
  });
});

describe("flaggedIds and liveFlagged", () => {
  const OLD: Account = { ...POT, id: "old", archived: true };
  test("flaggedIds keeps an archived flagged row", () => {
    expect([...flaggedIds([CHK, POT, OLD], isPot)].sort()).toEqual(["old", "pot"]);
    expect(flaggedIds([CHK], isPot).size).toBe(0);
  });
  test("liveFlagged skips an archived flagged row", () => {
    expect(liveFlagged([CHK, OLD, POT], isPot)?.id).toBe("pot");
    expect(liveFlagged([CHK, OLD], isPot)).toBeNull();
  });
});

describe("availableCents", () => {
  test("the balance less the floor; null while the balance is unknown", () => {
    expect(availableCents(50000, 10000)).toBe(40000);
    expect(availableCents(null, 10000)).toBeNull();
  });
});

describe("sumSetAside", () => {
  const rows = [setAside, pay, payback, direct, row("chk", "2026-03-05", -9000)];
  test("adds each kind; amounts out are positive", () => {
    expect(sumSetAside(rows, ids, {}, "2026-01-01", "2026-12-31")).toEqual({ payCents: 15000, setAsideCents: 15000, paybackCents: 3000, directCents: 2500 });
  });
  test("a skipped row is left out", () => {
    expect(sumSetAside(rows, ids, {}, "2026-01-01", "2026-12-31", (t) => t === direct).directCents).toBe(0);
  });
  test("a row dated outside the span is not counted; both ends are included", () => {
    expect(sumSetAside(rows, ids, {}, "2026-03-03", "2026-03-20")).toEqual({ payCents: 15000, setAsideCents: 0, paybackCents: 3000, directCents: 0 });
  });
});

describe("givingSetAsidePot", () => {
  const pot: CharityPot = {
    on: true, name: "Giving", kind: "percent", rateBps: 1000, fixedCents: null, fixedFrom: null,
    counts: { me: true, partner: false, joint: true }, floorCents: 10000,
  };
  test("pay landing in a giving pot is income, and the pot aims at what is owed", () => {
    const s = givingSetAsidePot(pot, [CHK, POT], 42000);
    expect(s.kind).toBe("giving");
    expect(s.depositsAreIncome).toBe(true);
    expect(s.target).toEqual({ type: "owed", owedCents: 42000 });
    expect(s.name).toBe("Giving");
    expect(s.on).toBe(true);
    expect([...s.accountIds]).toEqual(["pot"]);
    expect(s.account?.id).toBe("pot");
    expect(s.floorCents).toBe(10000);
  });
});
