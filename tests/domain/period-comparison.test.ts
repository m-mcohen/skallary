// tests/domain/period-comparison.test.ts -- the Dashboard's Compare periods card: two ranges as
// monthly averages, the same-days rule for a range "so far", months before the records left out,
// and agreement with skl spending's totals. Every figure below is worked by hand. Values invented.
import { describe, expect, test } from "vitest";
import { amountsForPeriod, buildPeriodComparison, resolveComparisonPeriods, type ComparisonRangeId } from "../../src/domain/period-comparison";
import { buildSpendingReport } from "../../src/domain/spending-report";
import { DEFAULT_SALARY_ASSUMPTIONS } from "../../src/domain/salary";
import type { MonthSource } from "../../src/domain/dashboard-month";
import type { Account, NormalizedTxn } from "../../src/domain/types";

const accounts: Account[] = [
  { id: "chk", name: "Checking", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
  { id: "brk", name: "Brokerage", type: "investment", institution: null, currency: "USD", isOwned: true, includeInSpend: false, owner: "me" },
];
const mapping: Record<string, string> = {};

let n = 0;
const txn = (date: string, cents: number, category: string, extra: Partial<NormalizedTxn> = {}): NormalizedTxn =>
  ({ sourceTransactionId: `t${++n}`, accountId: "chk", date, amountCents: cents, sourceCategory: category, merchant: null, isTransfer: false, sourceUpdatedAt: null, payee: "Invented Store", ...extra }) as NormalizedTxn;

// Records begin Sep 1, 2026. November has pay but no spending.
const FALL: NormalizedTxn[] = [
  txn("2026-09-01", 200_000, "Paychecks"),
  txn("2026-09-05", -30_000, "Groceries"),
  txn("2026-09-20", -5_000, "Dining"),
  txn("2026-10-01", 200_000, "Paychecks"),
  txn("2026-10-02", -50_000, "Transfer", { isTransfer: true }), // moving money: never spending
  txn("2026-10-03", -36_000, "Groceries"),
  txn("2026-10-04", -99_900, "Groceries", { accountId: "brk" }), // an account left out of spending
  txn("2026-10-12", 6_000, "Groceries"), // a refund lowers its line
  txn("2026-10-25", -4_000, "Dining"),
  txn("2026-11-01", 200_000, "Paychecks"),
  txn("2026-12-01", 200_000, "Paychecks"),
  txn("2026-12-04", -9_000, "Groceries"),
  txn("2026-12-08", -3_000, "Dining"),
];

const source = (prepared: NormalizedTxn[], today: string): MonthSource => ({
  prepared, accounts, mapping, budgetLines: [], today, firstMonth: prepared.length ? prepared.map((t) => t.date).sort()[0].slice(0, 7) : null,
});

describe("dates", () => {
  test("the five whole-month ranges and the two ranges so far, on a mid-month day", () => {
    const at = (id: ComparisonRangeId) => resolveComparisonPeriods(id, id, "2026-12-09", "2000-01-01").left;
    expect(at("this-month")).toMatchObject({ ranges: [{ from: "2026-12-01", to: "2026-12-09" }], months: 1, soFar: true, dates: "Dec 1 to Dec 9, 2026" });
    expect(at("last-month")).toMatchObject({ ranges: [{ from: "2026-11-01", to: "2026-11-30" }], months: 1, soFar: false });
    expect(at("last-3").ranges.map((r) => r.from)).toEqual(["2026-09-01", "2026-10-01", "2026-11-01"]);
    expect(at("last-3").dates).toBe("Sep 1 to Nov 30, 2026");
    expect(at("last-6").months).toBe(6);
    expect(at("last-12")).toMatchObject({ months: 12, dates: "Dec 1, 2025 to Nov 30, 2026" });
    expect(at("this-year")).toMatchObject({ months: 12, soFar: true, dates: "Jan 1 to Dec 9, 2026" });
    expect(at("this-year").ranges[11]).toEqual({ from: "2026-12-01", to: "2026-12-09" });
    expect(at("last-year")).toMatchObject({ months: 12, soFar: false, dates: "Jan 1 to Dec 31, 2025" });
  });

  test("this month so far against last month counts the same days of last month", () => {
    const p = resolveComparisonPeriods("this-month", "last-month", "2026-12-09", "2000-01-01");
    expect(p.right).toMatchObject({ ranges: [{ from: "2026-11-01", to: "2026-11-09" }], sameDaysThrough: 9, dates: "Nov 1 to Nov 9, 2026" });
  });

  test("this month so far against an average counts the same days of every month", () => {
    const p = resolveComparisonPeriods("last-3", "this-month", "2026-12-09", "2000-01-01");
    expect(p.left.ranges).toEqual([
      { from: "2026-09-01", to: "2026-09-09" },
      { from: "2026-10-01", to: "2026-10-09" },
      { from: "2026-11-01", to: "2026-11-09" },
    ]);
    expect(p.left.dates).toBe("Days 1 to 9 of each month, Sep 1 to Nov 9, 2026");
  });

  test("this year so far against last year is last year through the same date", () => {
    const p = resolveComparisonPeriods("last-year", "this-year", "2026-03-15", "2000-01-01");
    expect(p.left.ranges).toEqual([
      { from: "2025-01-01", to: "2025-01-31" },
      { from: "2025-02-01", to: "2025-02-28" },
      { from: "2025-03-01", to: "2025-03-15" },
    ]);
    expect(p.left).toMatchObject({ months: 3, dates: "Jan 1 to Mar 15, 2025" });
  });

  test("this year so far over several months against another range: only that range's last month is cut", () => {
    const p = resolveComparisonPeriods("this-year", "last-3", "2026-12-09", "2000-01-01");
    expect(p.right.ranges).toEqual([
      { from: "2026-09-01", to: "2026-09-30" },
      { from: "2026-10-01", to: "2026-10-31" },
      { from: "2026-11-01", to: "2026-11-09" },
    ]);
  });

  test("February: a later day is clamped to its last day; a month end is a whole month, not so far", () => {
    expect(resolveComparisonPeriods("this-month", "last-month", "2026-03-30", "2000-01-01").right.ranges).toEqual([{ from: "2026-02-01", to: "2026-02-28" }]);
    expect(resolveComparisonPeriods("this-month", "last-month", "2026-03-15", "2000-01-01").right.ranges).toEqual([{ from: "2026-02-01", to: "2026-02-15" }]);
    const end = resolveComparisonPeriods("this-month", "last-month", "2026-02-28", "2000-01-01");
    expect(end.left).toMatchObject({ ranges: [{ from: "2026-02-01", to: "2026-02-28" }], soFar: false });
    expect(end.right).toMatchObject({ ranges: [{ from: "2026-01-01", to: "2026-01-31" }], sameDaysThrough: null });
    // A leap year's Feb 29 a year back lands on Feb 28.
    expect(resolveComparisonPeriods("this-year", "last-year", "2028-02-29", "2000-01-01").right.ranges[1]).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });

  test("this year so far on a month's last day: last year counts the same months, not the whole year", () => {
    for (let m = 1; m <= 11; m++) {
      const mm = String(m).padStart(2, "0");
      const end = new Date(Date.UTC(2026, m, 0)).toISOString().slice(0, 10);
      const p = resolveComparisonPeriods("this-year", "last-year", end, "2000-01-01");
      expect(p.left).toMatchObject({ months: m, soFar: true });
      expect(p.right.months).toBe(m);
      expect(p.right.ranges[m - 1]).toEqual({ from: `2025-${mm}-01`, to: new Date(Date.UTC(2025, m, 0)).toISOString().slice(0, 10) });
      // Whole months on both sides: another range is not cut to days.
      const q = resolveComparisonPeriods("this-year", "last-3", end, "2000-01-01");
      expect(q.right.sameDaysThrough).toBeNull();
      expect(q.right.ranges.every((r) => r.to === new Date(Date.UTC(Number(r.from.slice(0, 4)), Number(r.from.slice(5, 7)), 0)).toISOString().slice(0, 10))).toBe(true);
    }
    const feb = resolveComparisonPeriods("this-year", "last-year", "2026-02-28", "2000-01-01");
    expect(feb.right.ranges).toEqual([
      { from: "2025-01-01", to: "2025-01-31" },
      { from: "2025-02-01", to: "2025-02-28" },
    ]);
    // A leap February's last day against a short one, and a short one against a leap one.
    expect(resolveComparisonPeriods("this-year", "last-year", "2028-02-29", "2000-01-01").right.ranges).toEqual([
      { from: "2027-01-01", to: "2027-01-31" },
      { from: "2027-02-01", to: "2027-02-28" },
    ]);
    expect(resolveComparisonPeriods("this-year", "last-year", "2029-02-28", "2000-01-01").right.ranges[1]).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    // Dec 31: the year is finished, so both years are whole.
    const dec = resolveComparisonPeriods("this-year", "last-year", "2026-12-31", "2000-01-01");
    expect(dec.left).toMatchObject({ months: 12, soFar: false, sameDaysThrough: null });
    expect(dec.right).toMatchObject({ months: 12, soFar: false, sameDaysThrough: null });
  });

  test("two ranges both so far are both read through today, unchanged", () => {
    const p = resolveComparisonPeriods("this-month", "this-year", "2026-12-09", "2000-01-01");
    expect(p.left.sameDaysThrough).toBeNull();
    expect(p.right.sameDaysThrough).toBeNull();
    expect(p.right.ranges[0]).toEqual({ from: "2026-01-01", to: "2026-01-31" });
  });
});

describe("figures, worked by hand", () => {
  test("Last 3 against Last 12: refunds, transfers and an account left out; an empty month counts; months before the records do not", () => {
    const c = buildPeriodComparison(source(FALL, "2026-12-09"), "last-3", "last-12");
    expect(c.available).toBe(true);
    // Sep 350.00 + Oct (360.00 - 60.00 + 40.00) + Nov 0 = 690.00 over 3 months.
    expect(c.left.totals).toEqual({ spendingCents: 69_000, incomeCents: 600_000, leftOverCents: 531_000, byLine: { Groceries: 60_000, Dining: 9_000 } });
    expect(c.left.averages).toEqual({ spendingCents: 23_000, incomeCents: 200_000, leftOverCents: 177_000, byLine: { Groceries: 20_000, Dining: 3_000 } });
    // Last 12 reaches back before Sep 1: only Sep, Oct and Nov are counted, not nine months of zero.
    expect(c.right.period).toMatchObject({ months: 3, shortened: true, dates: "Sep 1 to Nov 30, 2026" });
    expect(c.right.averages.spendingCents).toBe(23_000);
    expect(c.difference).toEqual({ spendingCents: 0, incomeCents: 0, leftOverCents: 0 });
  });

  test("this month so far against last month: same days, a line on one side only, sorted by the size of the difference", () => {
    const c = buildPeriodComparison(source(FALL, "2026-12-09"), "this-month", "last-month");
    expect(c.left.averages).toMatchObject({ spendingCents: 12_000, incomeCents: 200_000, leftOverCents: 188_000 });
    // Nov 1 to 9: pay, no spending.
    expect(c.right.averages).toMatchObject({ spendingCents: 0, incomeCents: 200_000, leftOverCents: 200_000 });
    expect(c.difference).toEqual({ spendingCents: -12_000, incomeCents: 0, leftOverCents: 12_000 });
    expect(c.lines).toEqual([
      { line: "Groceries", leftCents: 9_000, rightCents: 0, differenceCents: -9_000 },
      { line: "Dining", leftCents: 3_000, rightCents: 0, differenceCents: -3_000 },
    ]);
  });

  test("Last 3 against this month so far: the same nine days of each of the three months", () => {
    const c = buildPeriodComparison(source(FALL, "2026-12-09"), "last-3", "this-month");
    // Sep 1-9: 300.00; Oct 1-9: 360.00 (the refund on the 12th and Dining on the 25th fall outside); Nov 1-9: 0.
    expect(c.left.totals.spendingCents).toBe(66_000);
    expect(c.left.averages).toMatchObject({ spendingCents: 22_000, incomeCents: 200_000, leftOverCents: 178_000 });
    expect(c.lines.map((l) => l.line)).toEqual(["Groceries", "Dining"]);
    expect(c.lines[0]).toEqual({ line: "Groceries", leftCents: 22_000, rightCents: 9_000, differenceCents: -13_000 });
  });

  test("lines with equal differences sort by name", () => {
    const rows = [txn("2026-11-01", -1_000, "Books"), txn("2026-11-02", -1_000, "Art"), txn("2026-12-01", 0, "Paychecks")];
    const c = buildPeriodComparison(source(rows, "2026-12-31"), "last-month", "this-month");
    expect(c.lines.map((l) => l.line)).toEqual(["Art", "Books"]);
  });

  test("no records before this month: nothing to compare, never a row of zeros", () => {
    const c = buildPeriodComparison(source([txn("2026-12-01", -1_000, "Groceries")], "2026-12-09"), "last-3", "last-12");
    expect(c.available).toBe(false);
    expect(c.left.period.months).toBe(0);
    expect(buildPeriodComparison(source([], "2026-12-09"), "this-month", "this-month").available).toBe(false);
  });

  test("records that begin mid-month keep that month; only the months before it are left out", () => {
    const rows = [txn("2026-10-15", -2_000, "Groceries"), txn("2026-11-03", -4_000, "Groceries")];
    const c = buildPeriodComparison(source(rows, "2026-12-09"), "last-3", "last-month");
    expect(c.left.period.ranges).toEqual([
      { from: "2026-10-01", to: "2026-10-31" },
      { from: "2026-11-01", to: "2026-11-30" },
    ]);
    expect(c.left.period).toMatchObject({ months: 2, shortened: true });
    // (20.00 + 40.00) / 2 months.
    expect(c.left.averages.spendingCents).toBe(3_000);
  });
});

describe("agrees with skl spending", () => {
  // A year of invented spending in 2025, with a refund, a transfer and an account left out.
  const YEAR: NormalizedTxn[] = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, "0");
    YEAR.push(txn(`2025-${mm}-01`, 300_000, "Paychecks"));
    YEAR.push(txn(`2025-${mm}-07`, -(20_000 + m * 1_013), "Groceries"));
    YEAR.push(txn(`2025-${mm}-18`, -(4_000 + m * 211), "Dining"));
    if (m % 4 === 0) YEAR.push(txn(`2025-${mm}-22`, 2_500, "Groceries"));
    YEAR.push(txn(`2025-${mm}-23`, -70_000, "Transfer", { isTransfer: true }));
    YEAR.push(txn(`2025-${mm}-24`, -12_345, "Dining", { accountId: "brk" }));
  }
  YEAR.push(txn("2026-01-05", -11_100, "Groceries"), txn("2026-02-10", -7_700, "Dining"));
  const report = (year: string, today: string) =>
    buildSpendingReport({ prepared: YEAR, accounts, mapping, lines: [], changes: [], bigMonths: [], notes: [], settings: [], salary: DEFAULT_SALARY_ASSUMPTIONS, plan: null, year, today });

  test("last year as a whole: the comparison's total spending equals skl spending's total for that year", () => {
    const c = buildPeriodComparison(source(YEAR, "2026-02-14"), "last-year", "last-month");
    expect(c.left.period.months).toBe(12);
    expect(c.left.totals.spendingCents).toBe(report("2025", "2026-02-14").totals.spentCents);
    expect(c.left.totals.spendingCents).toBeGreaterThan(0);
  });

  test("records that begin mid-January: last year keeps January, the same total as skl spending", () => {
    const rows = [txn("2025-01-15", -10_000, "Groceries"), txn("2025-02-10", -20_000, "Groceries")];
    const c = buildPeriodComparison(source(rows, "2026-03-10"), "last-year", "last-month");
    const spending = buildSpendingReport({ prepared: rows, accounts, mapping, lines: [], changes: [], bigMonths: [], notes: [], settings: [], salary: DEFAULT_SALARY_ASSUMPTIONS, plan: null, year: "2025", today: "2026-03-10" });
    expect(spending.totals.spentCents).toBe(30_000);
    expect(c.left.totals.spendingCents).toBe(30_000);
  });

  test("this year so far: the same total as skl spending for the year to date", () => {
    const c = buildPeriodComparison(source(YEAR, "2026-02-14"), "this-year", "this-month");
    expect(c.left.totals.spendingCents).toBe(11_100 + 7_700);
    expect(c.left.totals.spendingCents).toBe(report("2026", "2026-02-14").totals.spentCents);
    expect(amountsForPeriod(source(YEAR, "2026-02-14"), [{ from: "2026-01-01", to: "2026-02-14" }]).spendingCents).toBe(18_800);
  });
});
