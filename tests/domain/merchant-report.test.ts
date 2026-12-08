// tests/domain/merchant-report.test.ts
// The shared figures behind `skl merchants` and `skl transactions`: the same rows the
// Reports view counts, ranked by merchant, listed newest first, with the period and name
// words each command refuses or prints. Invented data only.
import { describe, expect, test } from "vitest";
import { byMerchant, reportEntries, reportRows, shareText, spendingView } from "../../src/domain/report-view";
import {
  answerRange,
  buildMerchantsReport,
  buildTransactionsList,
  limitFrom,
  periodWords,
  resolveLine,
  resolveMerchant,
} from "../../src/domain/merchant-report";
import type { Account, NormalizedTxn } from "../../src/domain/types";

const acct = (id: string, name: string, includeInSpend: boolean) =>
  ({ id, name, type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend, owner: "me" }) as Account;
const accounts = [acct("chk", "Everyday Checking", true), acct("card", "Everyday Card", true), acct("old", "Old Card", false)];

const spend = (id: string, accountId: string, date: string, amountCents: number, sourceCategory: string, merchant: string, over: Partial<NormalizedTxn> = {}) =>
  ({ sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant, isTransfer: false, sourceUpdatedAt: null, ...over }) as NormalizedTxn;

const prepared: NormalizedTxn[] = [
  spend("g1", "chk", "2026-03-02", -7125, "Groceries", "Corner Grocer"),
  spend("g2", "card", "2026-03-09", -6480, "Groceries", "CORNER GROCER #12"),
  spend("g3", "chk", "2026-03-20", 1000, "Groceries", "Corner Grocer"),
  spend("p1", "chk", "2026-03-05", -18107, "Utilities", "City Power"),
  spend("d1", "chk", "2026-02-11", -4200, "Dining", "Noodle Bar"),
  spend("x1", "old", "2026-03-07", -9900, "Groceries", "Corner Grocer"),
  spend("pay", "chk", "2026-03-15", 500000, "Paychecks", "Employer"),
  spend("t1", "chk", "2026-03-25", -30000, "Transfer", "Transfer to savings", { isTransfer: true }),
];
const nameOf = (t: NormalizedTxn) => (t.merchant === "CORNER GROCER #12" ? "Corner Grocer" : (t.merchant ?? ""));
const rows = reportRows(prepared, accounts, {}, "expense", nameOf);
const allNames = prepared.map(nameOf);
const today = "2026-12-07";
const march = { from: "2026-03-01", to: "2026-03-31" };
const base = { rows, allNames, prepared, nameOf, accounts, today };

describe("shared figures for merchants and transactions", () => {
  test("reportRows are reportEntries with id, account and merchant", () => {
    const rows = reportRows(prepared, accounts, {}, "expense", nameOf);
    expect(rows.map(({ id, accountId, ...e }) => e)).toEqual(reportEntries(prepared, accounts, {}, "expense", nameOf));
    expect(rows.find((r) => r.id === "g2")).toMatchObject({ accountId: "card", merchant: "Corner Grocer", cents: 6480 });
    expect(rows.some((r) => ["x1", "pay", "t1"].includes(r.id))).toBe(false);
  });
  test("merchants are ranked by purchases with refunds apart, as the Reports view", () => {
    const r = buildMerchantsReport({ rows, allNames, range: march, today, line: null, merchant: null });
    const view = spendingView(byMerchant(reportEntries(prepared, accounts, {}, "expense", nameOf)), march, true);
    expect(r.merchants).toEqual([
      { merchant: "City Power", spentCents: 18107, charges: 1, share: shareText(18107, 31712) },
      { merchant: "Corner Grocer", spentCents: 13605, charges: 2, share: shareText(13605, 31712) },
    ]);
    expect([r.refundsCents, r.purchasesCents, r.totalCents]).toEqual([-1000, 31712, 30712]);
    expect([r.purchasesCents, r.totalCents]).toEqual([view.purchasesCents, view.totalCents]);
  });
  test("a named merchant is shown month by month, as its page figures", () => {
    const q1 = { from: "2026-01-01", to: "2026-03-31" };
    const r = buildMerchantsReport({ rows, allNames, range: q1, today, line: null, merchant: "corner grocer" });
    expect(r.detail).toEqual({ merchant: "Corner Grocer", months: [{ month: "2026-01", spentCents: 0 }, { month: "2026-02", spentCents: 0 }, { month: "2026-03", spentCents: 12605 }], purchasesCents: 13605, refundsCents: -1000, spentCents: 12605, charges: 2 });
    expect(r.detail!.spentCents).toBe(r.detail!.purchasesCents + r.detail!.refundsCents);
  });
  test("the list is newest first, cut at the limit, with a total over every match", () => {
    const all = buildTransactionsList({ ...base, range: march, line: null, merchant: null, limit: 100 });
    expect(all.rows.map((r) => r.date)).toEqual(["2026-03-20", "2026-03-09", "2026-03-05", "2026-03-02"]);
    expect(all.rows[1]).toEqual({ date: "2026-03-09", merchant: "Corner Grocer", amountCents: 6480, line: "Groceries", account: "Everyday Card" });
    expect([all.count, all.totalCents, all.leftOut]).toEqual([4, 30712, 3]);
    const cut = buildTransactionsList({ ...base, range: march, line: null, merchant: null, limit: 2 });
    expect([cut.rows.length, cut.count, cut.totalCents]).toEqual([2, 4, 30712]);
  });
  test("the list narrows by merchant and by budget line", () => {
    const m = buildTransactionsList({ ...base, range: march, line: null, merchant: "Corner Grocer", limit: 100 });
    expect([m.count, m.totalCents, m.leftOut]).toEqual([3, 12605, 1]);
    const l = buildTransactionsList({ ...base, range: march, line: "groceries", merchant: null, limit: 100 });
    expect([l.line, l.count, l.totalCents, l.leftOut]).toEqual(["Groceries", 3, 12605, 0]);
  });
  test("an empty period gives an empty answer, not a refusal", () => {
    const r = buildMerchantsReport({ rows, allNames, range: { from: "2025-01-01", to: "2025-01-31" }, today, line: null, merchant: null });
    expect([r.merchants, r.refundsCents, r.totalCents]).toEqual([[], null, 0]);
  });
  test("a row dated after today inside the period is counted, and the words say so far", () => {
    const year = { from: "2026-01-01", to: "2026-12-31" };
    const future = [...prepared, spend("f1", "chk", "2026-12-20", -500, "Groceries", "Corner Grocer")];
    const r = buildMerchantsReport({ rows: reportRows(future, accounts, {}, "expense", nameOf), allNames, range: year, today, line: null, merchant: null });
    expect(r.totalCents).toBe(30712 + 4200 + 500);
    expect(periodWords(year, today)).toBe("2026 so far");
  });
  test("periods", () => {
    expect(answerRange({ month: "2026-03" }, "year", today)).toEqual(march);
    expect(answerRange({ year: "2025" }, "month", today)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(answerRange({}, "year", today)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(answerRange({}, "month", today)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(answerRange({ from: "2026-03-01", to: "2026-03-15" }, "year", today)).toEqual({ from: "2026-03-01", to: "2026-03-15" });
    expect(() => answerRange({ month: "2026-13" }, "year", today)).toThrow("Give the month as YYYY-MM, such as 2026-03.");
    expect(() => answerRange({ from: "2026-03-01" }, "year", today)).toThrow("Give both --from and --to as YYYY-MM-DD");
    expect(() => answerRange({ from: "2026-03-02", to: "2026-03-01" }, "year", today)).toThrow("--from must not be after --to.");
    expect(() => answerRange({ month: "2026-03", year: "2026" }, "year", today)).toThrow("Choose one of --month, --year, or --from with --to.");
    expect(periodWords(march, today)).toBe("March 2026");
    expect(periodWords({ from: "2026-03-01", to: "2026-03-15" }, today)).toBe("2026-03-01 to 2026-03-15");
    expect(periodWords({ from: "2026-12-01", to: "2026-12-31" }, today)).toBe("December 2026 so far");
  });
  test("names", () => {
    const names = ["City Power", "Corner Cafe", "Corner Grocer"];
    expect(resolveMerchant("CITY POWER", names)).toBe("City Power");
    expect(resolveMerchant("grocer", names)).toBe("Corner Grocer");
    expect(() => resolveMerchant("corner", names)).toThrow('Several merchants match "corner": Corner Cafe, Corner Grocer. Use one full name.');
    expect(() => resolveMerchant("zzz", names)).toThrow('No merchant named "zzz". The closest: ');
    expect(() => resolveMerchant("x", [])).toThrow("No transactions in the app yet.");
    expect(resolveLine("groceries", ["Dining", "Groceries"])).toBe("Groceries");
    expect(() => resolveLine("grocer", ["Dining", "Groceries"])).toThrow('No budget line named "grocer" has spending. The closest: Groceries');
    expect(limitFrom(undefined)).toBe(100);
    expect(limitFrom("240")).toBe(240);
    for (const bad of ["0", "1.5", "abc", "10001"]) expect(() => limitFrom(bad)).toThrow("Give --limit as a whole number from 1 to 10000, such as 200.");
  });
  test("no spending at all refuses a budget line plainly, not with an empty closest list", () => {
    expect(() => resolveLine("Groceries", [])).toThrow("No spending in the app yet.");
    try { resolveLine("Groceries", []); } catch (e) { expect((e as { status: number }).status).toBe(404); }
    expect(() => buildMerchantsReport({ rows: [], allNames: [], range: march, today, line: "Groceries", merchant: null })).toThrow("No spending in the app yet.");
  });
  test("two rows on one date list newest id first", () => {
    const pair = [spend("a1", "chk", "2026-03-10", -100, "Groceries", "Corner Grocer"), spend("b2", "chk", "2026-03-10", -200, "Groceries", "Corner Grocer")];
    const list = buildTransactionsList({ ...base, rows: reportRows(pair, accounts, {}, "expense", nameOf), prepared: pair, range: march, line: null, merchant: null, limit: 100 });
    expect(list.rows.map((r) => r.amountCents)).toEqual([200, 100]);
  });
  test("a bad year, a date that does not exist and more than five matches are refused in plain words", () => {
    expect(() => answerRange({ year: "26" }, "year", today)).toThrow("Give the year as four digits, such as 2026.");
    expect(() => answerRange({ year: "twenty" }, "year", today)).toThrow("Give the year as four digits, such as 2026.");
    expect(() => answerRange({ from: "2026-02-30", to: "2026-03-01" }, "year", today)).toThrow("Give both --from and --to as YYYY-MM-DD");
    const shops = ["Shop A", "Shop B", "Shop C", "Shop D", "Shop E", "Shop F", "Shop G"];
    expect(() => resolveMerchant("shop", shops)).toThrow('Several merchants match "shop": Shop A, Shop B, Shop C, Shop D, Shop E and 2 more. Use one full name.');
    expect(() => resolveMerchant("shop", shops.slice(0, 5))).toThrow('Shop D, Shop E. Use one full name.');
  });
});

describe("a name typed exactly wins over a name that differs only in case", () => {
  const twins = ["BOOK BARN", "Book Barn", "City Power"];
  test("the same-case name wins; several case matches are refused", () => {
    expect(resolveMerchant("Book Barn", twins)).toBe("Book Barn");
    expect(resolveMerchant("BOOK BARN", twins)).toBe("BOOK BARN");
    expect(resolveMerchant("city power", twins)).toBe("City Power");
    expect(() => resolveMerchant("book barn", twins)).toThrow('Several merchants match "book barn": BOOK BARN, Book Barn. Use one full name.');
    try { resolveMerchant("book barn", twins); } catch (e) { expect((e as { status: number }).status).toBe(404); }
  });
  test("each name gets its own figures in the merchant list and the transactions list", () => {
    const pair = [
      spend("u1", "chk", "2026-03-04", -1111, "Shopping", "BOOK BARN"),
      spend("u2", "chk", "2026-03-06", -2222, "Shopping", "Book Barn"),
    ];
    const ownRows = reportRows(pair, accounts, {}, "expense", nameOf);
    const names = ["BOOK BARN", "Book Barn"];
    const own = { rows: ownRows, allNames: names, prepared: pair, nameOf, accounts, today, range: march, line: null };
    expect(buildMerchantsReport({ ...own, merchant: "Book Barn" }).detail).toMatchObject({ merchant: "Book Barn", spentCents: 2222, charges: 1 });
    expect(buildMerchantsReport({ ...own, merchant: "BOOK BARN" }).detail).toMatchObject({ merchant: "BOOK BARN", spentCents: 1111, charges: 1 });
    const list = buildTransactionsList({ ...own, merchant: "Book Barn", limit: 100 });
    expect([list.merchant, list.count, list.totalCents]).toEqual(["Book Barn", 1, 2222]);
    const upper = buildTransactionsList({ ...own, merchant: "BOOK BARN", limit: 100 });
    expect([upper.merchant, upper.count, upper.totalCents]).toEqual(["BOOK BARN", 1, 1111]);
  });
});
