// tests/domain/pots/health-pot.test.ts
//
// The HSA's rules: one role per row (healthRoleOf, written by applyHealthPot), the one reading of
// each role (healthKindOf, read first by classify), the name a role's figure carries
// (labelForFixedKind, lineNameOf), the facts the prepare functions hand the pass, eligibility, the
// input built from stored data and from a screen's accounts, and the ledger. Invented accounts and rows.
import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { classify, isIncomeCategory, isTransferCategory, labelForFixedKind, lineNameOf } from "../../../src/domain/dedup";
import { isInvestmentIncomeCategory, isSavingCategory } from "../../../src/domain/savings";
import { sideOf } from "../../../src/domain/budget-income";
import {
  NO_HEALTH_POT, applyHealthPot, cleanHealthMark, cleanHealthPot, cleanYearLimit, healthAccountIds, healthFactsFor,
  healthFigureOf, healthFlagProblem, healthInputFrom, healthInputOf, healthKindOf, healthLedger, healthLedgerRoleOf,
  healthPotAccount, healthRoleOf, healthRoleTakesMark, healthSetAsidePot, isHealthTransferRole, limitFor, rowCountsNowhere,
  stampHealthAccounts, type HealthFacts, type HealthInput, type HealthMark, type HealthPot, type HealthRole, type YearLimit,
} from "../../../src/domain/pots/health-pot";
import type { Account, NormalizedTxn } from "../../../src/domain/types";

function account(id: string, extra: Partial<Account> = {}): Account {
  return {
    id, name: `Account ${id}`, type: null, institution: null, currency: "USD",
    isOwned: true, includeInSpend: true, owner: "me", ...extra,
  };
}

const accounts: Account[] = [
  account("hsa"),
  account("hsa-old", { archived: true }),
  account("chk"),
  account("card"),
  account("pot", { maaserPot: true }),
  account("pcard", { includeInSpend: false, owner: "partner" }),
];

const health: HealthInput = {
  accountIds: new Set(["hsa", "hsa-old"]),
  mapping: {},
  medicalCategories: ["Medical", "Dental"],
  charityAccountIds: new Set(["pot"]),
  uncountedAccountIds: new Set(["pcard"]),
};

const pot: HealthPot = { on: true, name: "HSA", startMonth: "2025-12", categories: ["Medical", "Dental"] };
const today = "2026-06-30";

const prep = (rows: NormalizedTxn[], h: HealthInput = health, facts?: HealthFacts) => applyHealthPot(rows, h, facts);
const noFacts = (washed: string[] = []): HealthFacts => ({ filedCategories: new Map(), washed: new Set(washed) });

function row(id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null, extra: Partial<NormalizedTxn> = {}): NormalizedTxn {
  return {
    sourceTransactionId: id, accountId, date, amountCents, sourceCategory,
    merchant: null, isTransfer: false, sourceUpdatedAt: null, ...extra,
  };
}

// The fixture rows of the plan's first table.
const d1 = row("d1", "hsa", "2026-01-15", 15000, "Paychecks");
const d2 = row("d2", "hsa", "2026-02-15", 15000, null);
const d3 = row("d3", "hsa", "2026-03-10", 15000, null, { isTransfer: true, transferPartnerAccountId: "chk" });
const i1 = row("i1", "hsa", "2026-03-31", 120, "Interest");
const d0 = row("d0", "hsa-old", "2025-11-15", 9000, null);
const m1 = row("m1", "card", "2026-02-08", -3000, "Medical");
const m2 = row("m2", "card", "2026-02-20", 1000, "Medical");
const m3 = row("m3", "card", "2025-11-08", -5000, "Dental");
const m4 = row("m4", "card", "2026-04-02", -4000, "Dental");
const p1 = row("p1", "hsa", "2026-05-01", -1500, null, { isTransfer: true, transferPartnerAccountId: "chk" });
const s1 = row("s1", "hsa", "2026-05-20", -2500, "Medical");
const base = [d1, d2, d3, i1, d0, m1, m2, m3, m4, p1, s1];

const D = "2026-04-15";
const d4 = row("d4", "hsa", D, 15000, "Investing");
const d5 = row("d5", "hsa", D, 15000, "Retirement");
const d7 = row("d7", "hsa", D, 15000, null, { savingBucket: "Investing" });
const i2 = row("i2", "hsa", D, 130, "Interest");
const i3 = row("i3", "hsa", D, 130, "Dividends");
const i4 = row("i4", "hsa", D, 130, "Interest");
const i5 = row("i5", "hsa", D, 130, "Interest", { savingBucket: "Investing" });
const i6 = row("i6", "hsa", D, 130, "Other");
const i8 = row("i8", "hsa", D, 130, "Investing");
const p2 = row("p2", "hsa", D, -1500, "Investing", { transferPartnerAccountId: "chk" });
const p3 = row("p3", "hsa", D, -1500, "Medical", { transferPartnerAccountId: "chk", isTransfer: false });
const p4 = row("p4", "hsa", D, -1500, null, { transferByCorrection: true });
const p5 = row("p5", "hsa", D, -1500, "Credit Card Payment");
const p6 = row("p6", "hsa", D, -1500, "Medical", { isTransfer: false });
const s2 = row("s2", "hsa", D, -2500, "Investing");
const s5 = row("s5", "hsa", D, -2500, "Retirement");
const s6 = row("s6", "hsa", D, -2500, "Clinic");
const s3 = row("s3", "hsa", D, -2500, "Medical", { savingBucket: "Investing" });
const s4 = row("s4", "hsa", D, -2500, "Paychecks");
const s7 = row("s7", "hsa", D, -2500, "Interest");
const c1 = row("c1", "chk", D, -15000, null, { transferPartnerAccountId: "hsa", savingBucket: "Investing" });
const c2 = row("c2", "chk", D, -15000, "Investing", { transferPartnerAccountId: "hsa" });
const c3 = row("c3", "chk", D, -15000, "Retirement", { transferPartnerAccountId: "hsa" });
const c4 = row("c4", "chk", D, 1500, "Other Income", { transferPartnerAccountId: "hsa", isTransfer: false });
const x1 = row("x1", "hsa-old", D, -20000, null, { transferPartnerAccountId: "hsa" });
const x2 = row("x2", "hsa", D, 20000, "Investing", { transferPartnerAccountId: "hsa-old" });
const w1 = row("w1", "hsa", D, 500, null, { isWash: true });
const w2 = row("w2", "hsa", D, -500, null, { isWash: true });
const w3 = row("w3", "hsa", D, 130, "Interest", { isWash: true });
const w4 = row("w4", "hsa", D, -500, null, { isWash: false });
const w5 = row("w5", "hsa", D, -500, "Medical", { isWash: false });
const z1 = row("z1", "hsa", D, 0, "Medical");
const m5 = row("m5", "card", D, -3000, "Medical", { isTransfer: true });
const m6 = row("m6", "card", D, -3000, "Medical", { savingBucket: "Investing" });
const m7 = row("m7", "card", D, -3000, "Clinic");
const g1 = row("g1", "pot", D, -3000, "Medical");
const k1 = row("k1", "card", D, -3000, "Charity");
const g2 = row("g2", "pot", D, -5000, null, { transferPartnerAccountId: "hsa" });
const g3 = row("g3", "hsa", D, 5000, null, { transferPartnerAccountId: "pot" });
const u1 = row("u1", "pcard", D, -3000, "Medical");
const u2 = row("u2", "pcard", D, -15000, null, { transferPartnerAccountId: "hsa" });
const groceries = row("gr", "card", D, -4000, "Groceries");
const plainChk = row("ch", "chk", D, -800, null);

const mapped = (mapping: Record<string, string>): HealthInput => ({ ...health, mapping });

interface Line {
  name: string; row: NormalizedTxn; role: HealthRole | null; kind: string; notKind?: string; planningCategory?: string;
  h?: HealthInput; known?: { filedCategory?: string | null; washed?: boolean }; facts?: HealthFacts;
}

/** The kind the ordinary rules give a row, for the lines that say "as before". */
const before = (r: NormalizedTxn, h: HealthInput = health) => classify(r, h.mapping).kind;

const roleTable: Line[] = [
  { name: "d1 (Paychecks)", row: d1, role: "deposit", kind: "transfer", notKind: "income" },
  { name: "d2", row: d2, role: "deposit", kind: "transfer" },
  { name: "d3", row: d3, role: "deposit", kind: "transfer" },
  { name: "d4 (Investing)", row: d4, role: "deposit", kind: "transfer", notKind: "saving" },
  { name: "d5 (Retirement)", row: d5, role: "deposit", kind: "transfer", notKind: "saving" },
  { name: "d7 (saving bucket)", row: d7, role: "deposit", kind: "transfer", notKind: "saving" },
  { name: "i1 (Interest)", row: i1, role: "earnings", kind: "investment_income" },
  { name: "i2 (Interest mapped to Other)", row: i2, h: mapped({ Interest: "Other" }), role: "earnings", kind: "investment_income", planningCategory: "Interest" },
  { name: "i3 (Dividends)", row: i3, h: mapped({ Interest: "Other" }), role: "earnings", kind: "investment_income" },
  { name: "i4 (Interest mapped to Investing)", row: i4, h: mapped({ Interest: "Investing" }), role: "earnings", kind: "investment_income", notKind: "saving", planningCategory: "Interest" },
  { name: "i5 (Interest with a saving bucket)", row: i5, role: "earnings", kind: "investment_income", notKind: "saving", planningCategory: "Interest" },
  { name: "i6 (recategorized interest)", row: i6, known: { filedCategory: "Interest" }, facts: { filedCategories: new Map([["i6", "Interest"]]), washed: new Set() }, role: "earnings", kind: "investment_income", notKind: "expense", planningCategory: "Interest" },
  { name: "i8 (recategorized to Investing)", row: i8, known: { filedCategory: "Interest" }, facts: { filedCategories: new Map([["i8", "Interest"]]), washed: new Set() }, role: "earnings", kind: "investment_income", notKind: "saving", planningCategory: "Interest" },
  { name: "i7 (i6 with no filed category)", row: i6, role: "deposit", kind: "transfer" },
  { name: "p1", row: p1, role: "payback", kind: "transfer" },
  { name: "p2 (Investing)", row: p2, role: "payback", kind: "transfer", notKind: "saving" },
  { name: "p3 (corrected to Medical)", row: p3, role: "payback", kind: "transfer", notKind: "expense" },
  { name: "p4 (marked a transfer)", row: p4, role: "payback", kind: "transfer" },
  { name: "p5 (Credit Card Payment)", row: p5, role: "payback", kind: "transfer" },
  { name: "p6 (unmatched, Medical)", row: p6, role: "paidStraight", kind: "expense" },
  { name: "s1", row: s1, role: "paidStraight", kind: "expense" },
  { name: "s2 (Investing)", row: s2, role: "paidStraight", kind: "expense", notKind: "saving", planningCategory: "Uncategorized" },
  { name: "s5 (Retirement)", row: s5, role: "paidStraight", kind: "expense", planningCategory: "Uncategorized" },
  { name: "s6 (Clinic mapped to Investing)", row: s6, h: mapped({ Clinic: "Investing" }), role: "paidStraight", kind: "expense", planningCategory: "Uncategorized" },
  { name: "s3 (Medical with a saving bucket)", row: s3, role: "paidStraight", kind: "expense", notKind: "saving", planningCategory: "Medical" },
  { name: "s4 (Paychecks)", row: s4, role: "paidStraight", kind: "expense", notKind: "income", planningCategory: "Uncategorized" },
  { name: "s7 (Interest)", row: s7, role: "paidStraight", kind: "expense", notKind: "investment_income", planningCategory: "Uncategorized" },
  { name: "c1 (saving bucket)", row: c1, role: "depositLeg", kind: "transfer", notKind: "saving" },
  { name: "c2 (Investing)", row: c2, role: "depositLeg", kind: "transfer", notKind: "saving" },
  { name: "c3 (Retirement)", row: c3, role: "depositLeg", kind: "transfer" },
  { name: "c4 (Other Income)", row: c4, role: "paybackLeg", kind: "transfer", notKind: "income" },
  { name: "x1", row: x1, role: "internal", kind: "transfer" },
  { name: "x2 (Investing)", row: x2, role: "internal", kind: "transfer", notKind: "saving" },
  { name: "w1", row: w1, role: "washed", kind: "transfer" },
  { name: "w2", row: w2, role: "washed", kind: "transfer" },
  { name: "w3 (the caller washed it; the HSA did not)", row: w3, known: { washed: false }, facts: noFacts(), role: "earnings", kind: "investment_income" },
  { name: "w4 (the HSA washed it)", row: w4, known: { washed: true }, facts: noFacts(["w4"]), role: "washed", kind: "transfer" },
  { name: "w5 (not washed)", row: w5, known: { washed: false }, facts: noFacts(), role: "paidStraight", kind: "expense" },
  { name: "a zero amount on hsa", row: z1, role: null, kind: before(z1) },
  { name: "m1", row: m1, role: "medical", kind: "expense" },
  { name: "m3", row: m3, role: "medical", kind: "expense" },
  { name: "m4", row: m4, role: "medical", kind: "expense" },
  { name: "m2 (a refund)", row: m2, role: "medical", kind: "expense" },
  { name: "m5 (a transfer)", row: m5, role: null, kind: "transfer" },
  { name: "m6 (a saving bucket)", row: m6, role: null, kind: "saving" },
  { name: "m7 (Clinic mapped to Medical)", row: m7, h: mapped({ Clinic: "Medical" }), role: "medical", kind: "expense" },
  { name: "m1 with only Dental ticked", row: m1, h: { ...health, medicalCategories: ["Dental"] }, role: null, kind: before(m1) },
  { name: "g1 (Medical from the charity pot's account)", row: g1, role: null, kind: before(g1) },
  { name: "k1 (the giving category ticked by hand)", row: k1, h: { ...health, medicalCategories: ["Medical", "Charity"] }, role: null, kind: "expense" },
  { name: "g2 (charity pot's account to the HSA)", row: g2, role: null, kind: before(g2) },
  { name: "g3 (the HSA's side)", row: g3, role: "deposit", kind: "transfer" },
  { name: "u1 (Medical on an account that is not counted)", row: u1, role: null, kind: before(u1) },
  { name: "u2 (a deposit sent from an account that is not counted)", row: u2, role: "depositLeg", kind: "transfer" },
  { name: "a Groceries row", row: groceries, role: null, kind: before(groceries) },
  { name: "a chk row with no partner", row: plainChk, role: null, kind: before(plainChk) },
];

describe("the role table", () => {
  for (const line of roleTable) {
    test(line.name, () => {
      const h = line.h ?? health;
      expect(healthRoleOf(line.row, h, line.known)).toBe(line.role);
      const prepared = prep([line.row], h, line.facts)[0];
      expect(prepared.healthRole ?? null).toBe(line.role);
      const c = classify(prepared, h.mapping);
      expect(c.kind).toBe(line.kind);
      if (line.notKind) expect(c.kind).not.toBe(line.notKind);
      if (line.planningCategory) expect(c.planningCategory).toBe(line.planningCategory);
      if (line.role === null) expect(prepared).toBe(line.row);
    });
  }

  test("w3 prepared with no facts reads its own wash flag", () => {
    const prepared = prep([w3])[0];
    expect(prepared.healthRole).toBe("washed");
    expect(classify(prepared, {}).kind).toBe("transfer");
  });

  test("g1 and u1 read medical once their account sets are empty", () => {
    expect(healthRoleOf(g1, { ...health, charityAccountIds: new Set() })).toBe("medical");
    expect(healthRoleOf(u1, { ...health, uncountedAccountIds: new Set() })).toBe("medical");
  });
});

test("the pass changes one field", () => {
  for (const line of roleTable) {
    const prepared = prep([line.row], line.h ?? health, line.facts)[0];
    const { healthRole, ...rest } = prepared;
    expect(rest).toEqual(line.row);
    expect(prepared.savingBucket).toBe(line.row.savingBucket);
    expect(prepared.isTransfer).toBe(line.row.isTransfer);
    expect(prepared.isWash).toBe(line.row.isWash);
    expect(prepared.sourceCategory).toBe(line.row.sourceCategory);
    expect(healthRole ?? null).toBe(line.role);
  }
});

test("no HSA, no change", () => {
  const rows = roleTable.map((l) => l.row);
  expect(applyHealthPot(rows, NO_HEALTH_POT)).toBe(rows);
  for (const r of rows) expect(healthRoleOf(r, NO_HEALTH_POT)).toBeNull();
});

test("classify reads the role first", () => {
  const conflicting = { isWash: true, transferByCorrection: false, savingBucket: "Retirement" };
  expect(classify(row("a", "hsa", D, 100, "Investing", { ...conflicting, healthRole: "deposit" }), {}))
    .toEqual({ kind: "transfer", planningCategory: "Investing" });
  const worse = { isWash: true, transferByCorrection: true, savingBucket: "Investing" };
  expect(classify(row("b", "hsa", D, -100, "Retirement", { ...worse, healthRole: "paidStraight" }), {}).kind).toBe("expense");
  expect(classify(row("c", "hsa", D, 100, "Retirement", { ...worse, healthRole: "earnings" }), {}).kind).toBe("investment_income");
  expect(classify(row("d", "card", D, -100, "Medical", { isTransfer: true, healthRole: "medical" }), {}).kind).toBe("transfer");
});

test("healthKindOf gives each role one reading", () => {
  const expected: Record<HealthRole, string | null> = {
    deposit: "transfer", depositLeg: "transfer", payback: "transfer", paybackLeg: "transfer", internal: "transfer",
    washed: "transfer", paidStraight: "expense", earnings: "investment_income", medical: null,
  };
  for (const [role, kind] of Object.entries(expected)) {
    expect(healthKindOf(role as HealthRole)).toBe(kind);
    expect(isHealthTransferRole(role as HealthRole)).toBe(kind === "transfer");
  }
  expect(healthKindOf(undefined)).toBeNull();
  expect(healthKindOf(null)).toBeNull();
});

const CATEGORIES = ["Investing", "Retirement", "Paychecks", "Other Income", "Interest", "Dividends", "Credit Card Payment", "Transfer", "Medical", "Groceries", null];
const FIXED: HealthRole[] = ["deposit", "depositLeg", "payback", "paybackLeg", "internal", "washed", "paidStraight", "earnings"];

function namesAgree(c: { kind: string; planningCategory: string }) {
  if (c.kind === "expense") {
    expect(isSavingCategory(c.planningCategory)).toBe(false);
    expect(isTransferCategory(c.planningCategory)).toBe(false);
    expect(isIncomeCategory(c.planningCategory)).toBe(false);
    expect(isInvestmentIncomeCategory(c.planningCategory)).toBe(false);
    expect(sideOf(c.planningCategory)).toBe("spending");
  }
  if (c.kind === "investment_income") {
    expect(isInvestmentIncomeCategory(c.planningCategory)).toBe(true);
    expect(sideOf(c.planningCategory)).toBe("income");
  }
}

test("a role's name agrees with its kind", () => {
  for (const role of FIXED) {
    for (const category of CATEGORIES) {
      const c = classify(row("r", "hsa", D, -100, category, { healthRole: role }), {});
      namesAgree(c);
      if (c.kind === "transfer") expect(c.planningCategory).toBe(category ?? "Uncategorized");
    }
  }
  // With no role the ordinary rules already keep the invariant every reader relies on.
  for (const category of CATEGORIES) {
    for (const amount of [-100, 100]) {
      const c = classify(row("r", "card", D, amount, category), {});
      if (c.kind === "expense") namesAgree(c);
    }
  }
});

test("labelForFixedKind", () => {
  expect(labelForFixedKind("expense", "Medical", "Medical")).toBe("Medical");
  expect(labelForFixedKind("expense", "Investing", "Clinic")).toBe("Uncategorized");
  expect(labelForFixedKind("investment_income", "Other", "Interest")).toBe("Interest");
  expect(labelForFixedKind("investment_income", "Other", "Dividends")).toBe("Dividends");
  expect(labelForFixedKind("investment_income", "Investing", "Bank Credit")).toBe("Interest");
  expect(labelForFixedKind("transfer", "Investing", "Investing")).toBe("Investing");
});

describe("healthFactsFor", () => {
  const h = mapped({ "Bank Credit": "Interest" });
  const f1 = row("f1", "hsa", D, 130, "Bank Credit");
  const f2 = row("f2", "hsa", D, -130, null);
  const f3 = row("f3", "hsa", D, 500, null);
  const f4 = row("f4", "hsa", D, -500, null);
  const f5 = row("f5", "card", D, 700, null);
  const f6 = row("f6", "card", D, -700, null);
  const rows = [f1, f2, f3, f4, f5, f6];

  test("the HSA's own wash, read with the real mapping", () => {
    const facts = healthFactsFor(rows, rows, h);
    expect([...facts.washed].sort()).toEqual(["f2", "f3", "f4"]);
    expect([...facts.filedCategories.entries()]).toEqual([["f1", "Bank Credit"], ["f2", null], ["f3", null], ["f4", null]]);
    expect([...healthFactsFor(rows, rows, health).washed].sort()).toEqual(["f1", "f2", "f3", "f4"]);
  });

  test("a recategorize correction un-washes a row; a transfer mark does not", () => {
    const recategorized = rows.map((r) => (r === f4 ? { ...f4, sourceCategory: "Medical", isWash: false, transferByCorrection: false } : r));
    expect([...healthFactsFor(rows, recategorized, h).washed].sort()).toEqual(["f2", "f3"]);
    const marked = rows.map((r) => (r === f4 ? { ...f4, isTransfer: true, transferByCorrection: true } : r));
    expect(healthFactsFor(rows, marked, h).washed.has("f4")).toBe(true);
    expect(() => healthFactsFor(rows, rows.filter((r) => r !== f4), h)).not.toThrow();
  });
});

test("rowCountsNowhere", () => {
  const r = (extra: Partial<NormalizedTxn>) => row("r", "card", D, -100, null, extra);
  expect(rowCountsNowhere(r({ isTransfer: true }))).toBe(true);
  expect(rowCountsNowhere(r({ isWash: true }))).toBe(true);
  expect(rowCountsNowhere(r({ savingBucket: "Investing" }))).toBe(true);
  expect(rowCountsNowhere(r({}))).toBe(false);
  expect(rowCountsNowhere(r({ healthRole: "deposit" }))).toBe(true);
  expect(rowCountsNowhere(r({ healthRole: "paidStraight", savingBucket: "Investing" }))).toBe(false);
  expect(rowCountsNowhere(r({ healthRole: "medical", isTransfer: true }))).toBe(true);
});

describe("the ledger's roles", () => {
  const one = (r: NormalizedTxn, facts?: HealthFacts) => healthLedgerRoleOf(prep([r], health, facts)[0]);

  test("healthLedgerRoleOf on prepared rows", () => {
    for (const r of [d1, d2, d3, g3]) expect(one(r)).toBe("deposit");
    expect(one(i1)).toBeNull();
    for (const r of [m1, m2, m4]) expect(one(r)).toBe("medical");
    for (const r of [p1, p2, p3]) expect(one(r)).toBe("paidBack");
    for (const r of [s1, s2, s3, p6]) expect(one(r)).toBe("paidStraight");
    for (const r of [x1, x2, c1, c4, w1, g1, g2, u1, groceries]) expect(one(r)).toBeNull();
    expect(one(w4, noFacts(["w4"]))).toBeNull();
    expect(healthLedgerRoleOf(prep([k1], { ...health, medicalCategories: ["Medical", "Charity"] })[0])).toBeNull();
    expect(one(z1)).toBeNull();
  });

  test("the ledger only reads the role", () => {
    expect(healthLedgerRoleOf(m1)).toBeNull();
    expect(healthLedger({ prepared: base, accounts, pot, limits: [], marks: [], today })!.medicalCents).toBe(0);
    expect(healthLedgerRoleOf({ ...groceries, healthRole: "medical" })).toBe("medical");
  });

  test("the mark is read by healthFigureOf only", () => {
    const mark = (id: string): HealthMark => ({ sourceTransactionId: id, kind: "not_hsa", updatedAt: "t" });
    const pm1 = prep([m1])[0];
    const pd2 = prep([d2])[0];
    expect(healthLedgerRoleOf(pm1)).toBe("medical");
    expect(healthFigureOf(pm1, mark("m1"))).toBeNull();
    expect(healthLedgerRoleOf(pd2)).toBe("deposit");
    expect(healthFigureOf(pd2, mark("d2"))).toBeNull();
    expect(healthFigureOf(pd2)).toBe("deposit");
    expect(healthRoleTakesMark("deposit")).toBe(true);
    expect(healthRoleTakesMark("medical")).toBe(true);
    expect(healthRoleTakesMark("paidBack")).toBe(false);
    expect(healthRoleTakesMark("paidStraight")).toBe(false);
    expect(healthRoleTakesMark(null)).toBe(false);
  });
});

describe("which accounts read as the HSA's", () => {
  test("healthAccountIds", () => {
    const stored = [{ accountId: "a", current: true }, { accountId: "b", current: false }, { accountId: "c", current: false }];
    const list = [account("a"), account("b", { maaserPot: true })];
    expect(healthAccountIds(list, false, stored)).toEqual({ all: new Set(), current: null });
    expect(healthAccountIds(list, true, stored)).toEqual({ all: new Set(["a"]), current: "a" });
    expect(healthAccountIds([account("a", { maaserPot: true }), account("b")], true, [{ accountId: "a", current: true }, { accountId: "b", current: false }]))
      .toEqual({ all: new Set(["b"]), current: null });
    expect(healthAccountIds([account("a", { savingsDestination: "Investing" })], true, [{ accountId: "a", current: true }]).all.size).toBe(0);
  });

  test("eligibility reads the stored flag, not the displayed one", () => {
    expect(healthAccountIds([account("b", { maaserPot: true })], true, [{ accountId: "b", current: true }]).all.size).toBe(0);
    // The wrong input, on purpose: the same account after withPotAccount cleared its flag with the
    // charity pot off. It passes here, which is why the one reader (Task 7B) only ever hands this
    // function the accounts as stored.
    expect(healthAccountIds([account("b", { maaserPot: false })], true, [{ accountId: "b", current: true }]).all).toEqual(new Set(["b"]));
  });

  const stored = [{ accountId: "hsa", current: true }, { accountId: "hsa-old", current: false }];
  const ids = { all: new Set(["hsa", "hsa-old"]), current: "hsa" };

  test("healthInputFrom", () => {
    expect(healthInputFrom(accounts, null, stored, {})).toBe(NO_HEALTH_POT);
    expect(healthInputFrom(accounts, { on: false, categories: ["Medical"] }, stored, {})).toBe(NO_HEALTH_POT);
    expect(healthInputFrom(accounts, pot, [{ accountId: "pot", current: true }], {})).toBe(NO_HEALTH_POT);
    const mapping = { Clinic: "Medical" };
    const input = healthInputFrom(accounts, pot, stored, mapping);
    expect(input.accountIds).toEqual(healthAccountIds(accounts, true, stored).all);
    expect(input.mapping).toBe(mapping);
    expect(input.medicalCategories).toEqual(pot.categories);
    expect(input.charityAccountIds).toEqual(new Set(["pot"]));
    expect(input.uncountedAccountIds).toEqual(new Set(["pcard"]));
  });

  test("healthInputOf", () => {
    expect(healthInputOf(accounts, {})).toBe(NO_HEALTH_POT);
    const shown = stampHealthAccounts(accounts, ids, ["Medical", "Dental"], new Set(["pot"]));
    const input = healthInputOf(shown, {});
    expect(input.accountIds).toEqual(new Set(["hsa", "hsa-old"]));
    expect(input.medicalCategories).toEqual(["Medical", "Dental"]);
    expect(input.charityAccountIds).toEqual(new Set(["pot"]));
    expect(input.uncountedAccountIds).toEqual(new Set(["pcard"]));
    const charityOff = shown.map((a) => (a.id === "pot" ? { ...a, maaserPot: false } : a));
    expect(healthInputOf(charityOff, {}).charityAccountIds).toEqual(new Set(["pot"]));
    const neverStamped = stampHealthAccounts(accounts, ids, ["Medical"], new Set());
    expect(healthInputOf(neverStamped, {}).charityAccountIds).toEqual(new Set());
  });

  test("a screen and the server decide the same", () => {
    const rows = [...base, g1, g2, g3, u1, u2];
    const server = applyHealthPot(rows, healthInputFrom(accounts, pot, stored, {}));
    const shown = stampHealthAccounts(accounts, ids, pot.categories, new Set(["pot"]));
    expect(applyHealthPot(rows, healthInputOf(shown, {}))).toEqual(server);
    // The charity pot off: the screen gets the stored flag cleared for display, the stamp kept; the
    // server reads the same stored accounts as before.
    const shownOff = shown.map((a) => (a.id === "pot" ? { ...a, maaserPot: false } : a));
    const screenOff = applyHealthPot(rows, healthInputOf(shownOff, {}));
    expect(screenOff).toEqual(server);
    for (const id of ["g1", "g2"]) expect(screenOff.find((r) => r.sourceTransactionId === id)!.healthRole).toBeUndefined();
  });

  test("stampHealthAccounts", () => {
    const shown = stampHealthAccounts(accounts, ids, ["Medical"], new Set(["pot"]));
    for (const [i, a] of shown.entries()) expect(a.maaserPot).toBe(accounts[i].maaserPot);
    expect(shown.filter((a) => a.healthPotCategories).map((a) => a.id)).toEqual(["hsa", "hsa-old"]);
    expect(shown.filter((a) => a.healthPotCharityAccount).map((a) => a.id)).toEqual(["pot"]);
    expect(shown.filter((a) => a.healthPotCurrent).map((a) => a.id)).toEqual(["hsa"]);
    expect(shown[2]).toBe(accounts[2]);
    expect(healthPotAccount(shown)?.id).toBe("hsa");
    const none = stampHealthAccounts(accounts, { all: new Set(), current: null }, ["Medical"], new Set(["pot"]));
    expect(none).toBe(accounts);
    expect(none.some((a) => a.healthPotCharityAccount)).toBe(false);
  });
});

test("lineNameOf", () => {
  const mapping = { Clinic: "Medical" };
  expect(lineNameOf(row("a", "hsa", D, -1, null), mapping)).toBeNull();
  expect(lineNameOf(row("a", "hsa", D, -1, null, { healthRole: "paidStraight" }), mapping)).toBeNull();
  expect(lineNameOf(row("a", "card", D, -1, "Clinic"), mapping)).toBe("Medical");
  expect(lineNameOf(row("a", "card", D, -1, "Groceries"), mapping)).toBe("Groceries");
  expect(lineNameOf(row("a", "card", D, -1, "Investing"), mapping)).toBe("Investing");
  expect(lineNameOf(row("a", "hsa", D, -1, "Investing", { healthRole: "paidStraight" }), mapping)).toBe("Uncategorized");
  expect(lineNameOf(row("a", "hsa", D, -1, "Clinic", { healthRole: "paidStraight" }), mapping)).toBe("Medical");
  expect(lineNameOf(row("a", "card", D, -1, "Clinic", { healthRole: "medical" }), mapping)).toBe("Medical");
  for (const line of roleTable) {
    const r = line.row;
    expect(lineNameOf(r, mapping)).toBe(r.sourceCategory ? (mapping[r.sourceCategory as keyof typeof mapping] ?? r.sourceCategory) : null);
  }
});

describe("the ledger", () => {
  const limits: YearLimit[] = [{ year: 2026, limitCents: 400000, confirmed: true }];
  const ledger = (rows: NormalizedTxn[], extra: Partial<Parameters<typeof healthLedger>[0]> = {}) =>
    healthLedger({ prepared: rows, accounts, pot, limits, marks: [], today, ...extra })!;

  test("the base rows", () => {
    expect(ledger(prep(base))).toMatchObject({
      year: 2026, depositsCents: 45000, limitCents: 400000, limitConfirmed: true, limitCarriedFrom: null,
      roomCents: 355000, overCents: 0, since: "2025-12-01", medicalCents: 6000, paidBackCents: 1500,
      paidStraightCents: 2500, notYetPaidBackCents: 4500,
    });
  });

  test("what each added row does to the figures", () => {
    const start = ledger(prep(base));
    expect(ledger(prep([...base, d4, d5])).depositsCents).toBe(start.depositsCents + 30000);
    expect(ledger(prep([...base, x1, x2]))).toEqual(start);
    expect(ledger(prep([...base, w1, w2]))).toEqual(start);
    expect(ledger(prep([...base, g1, u1])).medicalCents).toBe(6000);
    const withInterest = prep([...base, i2, i4, i5, i6], health, { filedCategories: new Map([["i6", "Interest"]]), washed: new Set() });
    expect(ledger(withInterest).depositsCents).toBe(start.depositsCents);
    expect(ledger(prep([...base, s2, s3]))).toEqual({ ...start, paidStraightCents: start.paidStraightCents + 5000 });
    const paid = ledger(prep([...base, p2, p3]));
    expect(paid.paidBackCents).toBe(start.paidBackCents + 3000);
    expect(paid.notYetPaidBackCents).toBe(start.notYetPaidBackCents - 3000);
  });

  test("the limit", () => {
    expect(ledger(prep(base), { limits: [{ year: 2026, limitCents: 40000, confirmed: true }] })).toMatchObject({ overCents: 5000, roomCents: 0 });
    expect(ledger(prep(base), { limits: [{ year: 2025, limitCents: 400000, confirmed: true }] }))
      .toMatchObject({ limitCents: 400000, limitConfirmed: false, limitCarriedFrom: 2025 });
    expect(ledger(prep(base), { limits: [] })).toMatchObject({ limitCents: null, roomCents: null, overCents: null });
  });

  test("marks leave a deposit or a medical payment out", () => {
    const mark = (id: string): HealthMark => ({ sourceTransactionId: id, kind: "not_hsa", updatedAt: "t" });
    expect(ledger(prep(base), { marks: [mark("d2")] }).depositsCents).toBe(30000);
    expect(ledger(prep(base), { marks: [mark("m4")] }).medicalCents).toBe(2000);
    expect(classify(prep([d2])[0], {}).kind).toBe("transfer");
  });

  test("the earlier account's history counts", () => {
    expect(ledger(prep(base), { today: "2025-12-31" }).depositsCents).toBe(9000);
  });

  test("a second payback puts the person ahead", () => {
    const p9 = row("p9", "hsa", "2026-06-10", -9000, null, { isTransfer: true, transferPartnerAccountId: "chk" });
    const l = ledger(prep([...base, p9]));
    expect(l.paidBackCents).toBe(10500);
    expect(l.medicalCents).toBe(6000);
    expect(l.notYetPaidBackCents).toBe(-4500);
  });

  test("moving the HSA keeps history", () => {
    const old2 = row("o2", "hsa-old", "2025-12-05", 4000, "Paychecks");
    const oldRows = [d0, old2];
    const both = ledger(prep(oldRows), { today: "2025-12-31" });
    const onlyOld = ledger(prep(oldRows, { ...health, accountIds: new Set(["hsa-old"]) }), { today: "2025-12-31" });
    const sums = (l: ReturnType<typeof ledger>) => [l.depositsCents, l.medicalCents, l.paidBackCents, l.paidStraightCents, l.notYetPaidBackCents];
    expect(sums(both)).toEqual(sums(onlyOld));
    expect(both.depositsCents).toBe(13000);
  });

  test("the balance comes from the account in use now", () => {
    const ids = { all: new Set(["hsa", "hsa-old"]), current: "hsa" };
    const withBalance = accounts.map((a) => (a.id === "hsa" ? { ...a, balanceCents: 123400, balanceDate: "2026-06-29" } : a.id === "hsa-old" ? { ...a, balanceCents: 999900, balanceDate: "2025-01-01" } : a));
    const stamped = stampHealthAccounts(withBalance, ids, pot.categories, new Set(["pot"]));
    expect(ledger(prep(base), { accounts: stamped })).toMatchObject({ account: { id: "hsa", name: "Account hsa" }, balanceCents: 123400, balanceDate: "2026-06-29" });
    const noBalance = stampHealthAccounts(accounts, ids, pot.categories, new Set(["pot"]));
    expect(ledger(prep(base), { accounts: noBalance })).toMatchObject({ account: { id: "hsa", name: "Account hsa" }, balanceCents: null, balanceDate: null });
    const noCurrent = stampHealthAccounts(withBalance, { all: ids.all, current: null }, pot.categories, new Set(["pot"]));
    const l = ledger(prep(base), { accounts: noCurrent });
    expect(l).toMatchObject({ account: null, balanceCents: null, balanceDate: null, depositsCents: 45000, medicalCents: 6000 });
  });

  test("pot off", () => {
    expect(healthLedger({ prepared: prep(base), accounts, pot: { ...pot, on: false }, limits, marks: [], today })).toBeNull();
  });
});

test("healthFlagProblem", () => {
  expect(healthFlagProblem(account("a", { maaserPot: true }))).toBe("This account is the charity pot's account. An account can be one or the other.");
  expect(healthFlagProblem(account("a", { savingsDestination: "Investing" }))).toBe("This account is a savings destination. Clear that under Settings, Accounts before making it the HSA.");
  expect(healthFlagProblem(account("a", { archived: true }))).toBe("This account is archived.");
  expect(healthFlagProblem(account("a"))).toBeNull();
});

test("limitFor", () => {
  const limits: YearLimit[] = [{ year: 2024, limitCents: 300000, confirmed: true }, { year: 2025, limitCents: 400000, confirmed: true }];
  expect(limitFor(limits, 2025)).toEqual({ limitCents: 400000, confirmed: true, carriedFrom: null });
  expect(limitFor(limits, 2027)).toEqual({ limitCents: 400000, confirmed: false, carriedFrom: 2025 });
  expect(limitFor(limits, 2023)).toBeNull();
  expect(limitFor([], 2026)).toBeNull();
});

test("cleanHealthPot", () => {
  const ok = { on: true, name: " HSA ", startMonth: "2026-03", categories: ["Medical", "Dental"] };
  expect(cleanHealthPot(ok)).toEqual({ on: true, name: "HSA", startMonth: "2026-03", categories: ["Medical", "Dental"] });
  expect(cleanHealthPot({ ...ok, on: "yes" })).toBe("The HSA is either on or off.");
  expect(cleanHealthPot(null)).toBe("The HSA is either on or off.");
  expect(cleanHealthPot({ ...ok, name: "  " })).toBe("Give the HSA a name.");
  expect(cleanHealthPot({ ...ok, name: "x".repeat(41) })).toBe("The HSA's name is at most 40 characters.");
  expect(cleanHealthPot({ ...ok, startMonth: "2026-13" })).toBe("The start month reads like 2026-03.");
  expect(cleanHealthPot({ ...ok, categories: [] })).toBe("Tick at least one category that counts as medical spending.");
  expect(cleanHealthPot({ ...ok, categories: ["Medical", "Charity"] })).toBe("Charity is your giving category. It cannot also count as medical spending.");
});

test("cleanYearLimit", () => {
  expect(cleanYearLimit(2026, 415000)).toEqual({ year: 2026, limitCents: 415000, confirmed: true });
  expect(cleanYearLimit(2026, 0)).toEqual({ year: 2026, limitCents: 0, confirmed: true });
  expect(cleanYearLimit(1999, 100)).toBe("The year reads like 2026.");
  expect(cleanYearLimit(2026.5, 100)).toBe("The year reads like 2026.");
  expect(cleanYearLimit(2026, -1)).toBe("Type the limit in dollars and cents, zero or more.");
  expect(cleanYearLimit(2026, 1.5)).toBe("Type the limit in dollars and cents, zero or more.");
});

test("cleanHealthMark", () => {
  expect(cleanHealthMark("row-1", { kind: "not_hsa" })).toEqual({ sourceTransactionId: "row-1", kind: "not_hsa" });
  expect(cleanHealthMark("", { kind: "not_hsa" })).toBe("Unknown transaction.");
  expect(cleanHealthMark("row-1", { kind: "other" })).toBe("Unknown mark.");
});

test("healthSetAsidePot", () => {
  const p = healthSetAsidePot(pot, accounts, 400000);
  expect(p.kind).toBe("health");
  expect(p.depositsAreIncome).toBe(false);
  expect(p.target).toEqual({ type: "cap", capCents: 400000 });
});

// One decision point. src/domain/pots/health-pot.ts DECIDES what a row is to the HSA; two files
// only CARRY the ticked categories: server/services/healthAccounts.ts hands them to
// stampHealthAccounts and reads no row, and src/data/health-input.node.ts builds them from stored data.
test("one decision point", () => {
  const ROOT = join(__dirname, "../../..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) files.push(relative(ROOT, path).replace(/\\/g, "/"));
    }
  };
  for (const top of ["src", "server", "cli"]) walk(join(ROOT, top));
  const offenders = (pattern: RegExp, allowed: string[]) =>
    files.filter((f) => !allowed.includes(f) && pattern.test(readFileSync(join(ROOT, f), "utf8")));
  const DECIDES = "src/domain/pots/health-pot.ts";
  expect(offenders(/healthRole:\s*["'`]/, [DECIDES])).toEqual([]);
  expect(offenders(/\bhealthRoleOf\b/, [DECIDES])).toEqual([]);
  expect(offenders(/\.medicalCategories\b/, [DECIDES, "server/services/healthAccounts.ts"])).toEqual([]);
  expect(offenders(/\bmedicalCategories\b/, [DECIDES, "server/services/healthAccounts.ts", "src/data/health-input.node.ts"])).toEqual([]);
  expect(offenders(/\.(charityAccountIds|uncountedAccountIds)\b/, [DECIDES])).toEqual([]);
});
