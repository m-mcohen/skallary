// tests/domain/period-comparison.test.ts -- the Dashboard's Compare periods card: two ranges as
// monthly averages, the same-days rule for a range "so far", months before the records left out,
// and agreement with skl spending's totals. Every figure below is worked by hand. Values invented.
import { describe, expect, test } from "vitest";
import { amountsForPeriod, buildPeriodComparison, resolveComparisonPeriods, type ComparisonRangeId } from "../../src/domain/period-comparison";
import { buildSpendingReport } from "../../src/domain/spending-report";
import { formatDateRange, resolvePeriod } from "../../src/domain/period";
import { monthlyAverage, reportEntries, reportRange, spendingView } from "../../src/domain/report-view";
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
  test("each range's dates, and the months its average divides over, on a mid-month day", () => {
    const at = (id: ComparisonRangeId) => resolveComparisonPeriods(id, id, "2026-12-09", "2000-01-01").left;
    expect(at("this-month")).toMatchObject({ ranges: [{ from: "2026-12-01", to: "2026-12-09" }], months: 1, soFar: true, notAveraged: null, dates: "Dec 1 to Dec 9, 2026" });
    expect(at("last-month")).toMatchObject({ ranges: [{ from: "2026-11-01", to: "2026-11-30" }], months: 1, soFar: false });
    // Last 3 and Last 12 months: this month so far plus the 2 or 11 whole months before it; this month is not averaged.
    expect(at("last-3").ranges.map((r) => r.from)).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(at("last-3").averaged.map((r) => r.from)).toEqual(["2026-10-01", "2026-11-01"]);
    expect(at("last-3")).toMatchObject({ months: 2, soFar: true, notAveraged: "2026-12", dates: "Oct 1 to Dec 9, 2026" });
    expect(at("last-6").months).toBe(5);
    expect(at("last-12")).toMatchObject({ months: 11, notAveraged: "2026-12", dates: "Jan 1 to Dec 9, 2026" });
    // This year: January through November are over; December so far is in the range, not the average.
    expect(at("this-year")).toMatchObject({ months: 11, soFar: true, notAveraged: "2026-12", dates: "Jan 1 to Dec 9, 2026" });
    expect(at("this-year").ranges[11]).toEqual({ from: "2026-12-01", to: "2026-12-09" });
    expect(at("last-year")).toMatchObject({ months: 12, soFar: false, notAveraged: null, dates: "Jan 1 to Dec 31, 2025" });
  });

  test("this month so far against last month counts the same days of last month", () => {
    const p = resolveComparisonPeriods("this-month", "last-month", "2026-12-09", "2000-01-01");
    expect(p.right).toMatchObject({ ranges: [{ from: "2026-11-01", to: "2026-11-09" }], sameDaysThrough: 9, dates: "Nov 1 to Nov 9, 2026" });
  });

  test("this month so far against an average counts the same days of every month", () => {
    const p = resolveComparisonPeriods("last-3", "this-month", "2026-12-09", "2000-01-01");
    expect(p.left.ranges).toEqual([
      { from: "2026-10-01", to: "2026-10-09" },
      { from: "2026-11-01", to: "2026-11-09" },
    ]);
    expect(p.left.dates).toBe("Days 1 to 9 of each month, Oct 1 to Nov 9, 2026");
  });

  test("this year in January, so far, against last year is last year through the same date", () => {
    const p = resolveComparisonPeriods("last-year", "this-year", "2026-01-15", "2000-01-01");
    expect(p.left.ranges).toEqual([{ from: "2025-01-01", to: "2025-01-15" }]);
    expect(p.left).toMatchObject({ months: 1, sameDaysThrough: 15, dates: "Jan 1 to Jan 15, 2025" });
  });

  test("this year against last year, once a month is over: last year averages the same whole months", () => {
    const p = resolveComparisonPeriods("last-year", "this-year", "2026-03-15", "2000-01-01");
    expect(p.left.ranges).toEqual([
      { from: "2025-01-01", to: "2025-01-31" },
      { from: "2025-02-01", to: "2025-02-28" },
    ]);
    expect(p.left).toMatchObject({ months: 2, sameMonths: true, sameDaysThrough: null, dates: "Jan 1 to Feb 28, 2025" });
    expect(p.right).toMatchObject({ months: 2, notAveraged: "2026-03" });
  });

  test("this year against another range of whole months: nothing is cut; each averages its own months that are over", () => {
    const p = resolveComparisonPeriods("this-year", "last-3", "2026-12-09", "2000-01-01");
    expect(p.right.averaged).toEqual([
      { from: "2026-10-01", to: "2026-10-31" },
      { from: "2026-11-01", to: "2026-11-30" },
    ]);
    expect(p.right.sameDaysThrough).toBeNull();
    expect(p.left.sameDaysThrough).toBeNull();
  });

  test("February: a later day is clamped to its last day; on a month's last day the month is still so far, as on Reports", () => {
    expect(resolveComparisonPeriods("this-month", "last-month", "2026-03-30", "2000-01-01").right.ranges).toEqual([{ from: "2026-02-01", to: "2026-02-28" }]);
    expect(resolveComparisonPeriods("this-month", "last-month", "2026-03-15", "2000-01-01").right.ranges).toEqual([{ from: "2026-02-01", to: "2026-02-15" }]);
    // A month is over the day after its last day (report-view.ts completeMonths), so Feb 28 is still so far.
    const end = resolveComparisonPeriods("this-month", "last-month", "2026-02-28", "2000-01-01");
    expect(end.left).toMatchObject({ ranges: [{ from: "2026-02-01", to: "2026-02-28" }], soFar: true });
    expect(end.right).toMatchObject({ ranges: [{ from: "2026-01-01", to: "2026-01-28" }], sameDaysThrough: 28 });
    // A leap year's Feb 29 against last year's February lands on Feb 28.
    expect(resolveComparisonPeriods("this-month", "last-year", "2028-02-29", "2000-01-01").right.ranges[1]).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });

  test("this year against last year on each month's last day: the same whole months on both sides", () => {
    for (let m = 1; m <= 12; m++) {
      const end = new Date(Date.UTC(2026, m, 0)).toISOString().slice(0, 10);
      const p = resolveComparisonPeriods("this-year", "last-year", end, "2000-01-01");
      if (m === 1) {
        // January 31: no month is over yet, so this year is so far and last year runs through Jan 31.
        expect(p.left).toMatchObject({ months: 1, soFar: true });
        expect(p.right).toMatchObject({ ranges: [{ from: "2025-01-01", to: "2025-01-31" }], sameDaysThrough: 31 });
        continue;
      }
      expect(p.left).toMatchObject({ months: m - 1, soFar: true, notAveraged: end.slice(0, 7) });
      expect(p.right).toMatchObject({ months: m - 1, sameMonths: true });
      expect(p.right.ranges[m - 2]).toEqual({ from: `2025-${String(m - 1).padStart(2, "0")}-01`, to: new Date(Date.UTC(2025, m - 1, 0)).toISOString().slice(0, 10) });
      // Another range of whole months is not cut to days.
      const q = resolveComparisonPeriods("this-year", "last-3", end, "2000-01-01");
      expect(q.right.sameDaysThrough).toBeNull();
    }
  });

  test("this month so far against this year: the same days of this year's months that are over", () => {
    const p = resolveComparisonPeriods("this-month", "this-year", "2026-12-09", "2000-01-01");
    expect(p.left.sameDaysThrough).toBeNull();
    expect(p.right).toMatchObject({ months: 11, sameDaysThrough: 9 });
    expect(p.right.ranges[0]).toEqual({ from: "2026-01-01", to: "2026-01-09" });
    // In January both are so far, and both are read through today, unchanged.
    const jan = resolveComparisonPeriods("this-month", "this-year", "2026-01-20", "2000-01-01");
    expect(jan.left.ranges).toEqual([{ from: "2026-01-01", to: "2026-01-20" }]);
    expect(jan.right.ranges).toEqual([{ from: "2026-01-01", to: "2026-01-20" }]);
    expect(jan.right.sameDaysThrough).toBeNull();
  });
});

describe("figures, worked by hand", () => {
  test("Last 3 against Last 12: refunds, transfers and an account left out; an empty month counts; months before the records do not", () => {
    const c = buildPeriodComparison(source(FALL, "2026-12-09"), "last-3", "last-12");
    expect(c.available).toBe(true);
    // The totals run through today: Oct (360.00 - 60.00 + 40.00) + Nov 0 + Dec so far 120.00 = 460.00.
    expect(c.left.totals).toEqual({ spendingCents: 46_000, incomeCents: 600_000, leftOverCents: 554_000, byLine: { Groceries: 39_000, Dining: 7_000 } });
    // The average is over the two months that are over: 340.00 / 2. December so far is not in it.
    expect(c.left.averages).toEqual({ spendingCents: 17_000, incomeCents: 200_000, leftOverCents: 183_000, byLine: { Groceries: 15_000, Dining: 2_000 } });
    // Last 12 reaches back before Sep 1: only Sep, Oct and Nov are averaged, not nine months of zero.
    expect(c.right.period).toMatchObject({ months: 3, shortened: true, notAveraged: "2026-12", dates: "Sep 1 to Dec 9, 2026" });
    expect(c.right.averages.spendingCents).toBe(23_000);
    expect(c.difference).toEqual({ spendingCents: 6_000, incomeCents: 0, leftOverCents: -6_000 });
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

  test("Last 3 against this month so far: the same nine days of each of the two months that are over", () => {
    const c = buildPeriodComparison(source(FALL, "2026-12-09"), "last-3", "this-month");
    // Oct 1-9: 360.00 (the refund on the 12th and Dining on the 25th fall outside); Nov 1-9: 0.
    expect(c.left.totals.spendingCents).toBe(36_000);
    expect(c.left.averages).toMatchObject({ spendingCents: 18_000, incomeCents: 200_000, leftOverCents: 182_000 });
    expect(c.lines.map((l) => l.line)).toEqual(["Groceries", "Dining"]);
    expect(c.lines[0]).toEqual({ line: "Groceries", leftCents: 18_000, rightCents: 9_000, differenceCents: -9_000 });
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
    const c = buildPeriodComparison(source(rows, "2026-12-09"), "last-6", "last-month");
    expect(c.left.period.averaged).toEqual([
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
    const c = buildPeriodComparison(source(YEAR, "2026-02-14"), "this-year", "last-month");
    expect(c.left.totals.spendingCents).toBe(11_100 + 7_700);
    expect(c.left.totals.spendingCents).toBe(report("2026", "2026-02-14").totals.spentCents);
    expect(amountsForPeriod(source(YEAR, "2026-02-14"), [{ from: "2026-01-01", to: "2026-02-14" }]).spendingCents).toBe(18_800);
  });
});

// The walk-through found Reports' "Last 12 months" reading Jan 1 to Dec 9 while the card read Dec to Nov, and the
// two "This year" averages dividing by different months. One rule now: Last N months is this month so far plus the
// N-1 whole months before it (period.ts lastMonthsRange), and an average counts only months that are over.
describe("agrees with Reports", () => {
  // Fifteen months of invented spending, Sep 2025 to Dec 2026, with a refund and a transfer.
  const ROWS: NormalizedTxn[] = [];
  for (let i = 0; i < 16; i++) {
    const ym = new Date(Date.UTC(2025, 8 + i, 1)).toISOString().slice(0, 7);
    ROWS.push(txn(`${ym}-02`, 250_000, "Paychecks"));
    ROWS.push(txn(`${ym}-06`, -(18_000 + i * 731), "Groceries"));
    ROWS.push(txn(`${ym}-17`, -(3_000 + i * 97), "Dining"));
    if (i % 5 === 0) ROWS.push(txn(`${ym}-21`, 1_500, "Groceries"));
    ROWS.push(txn(`${ym}-23`, -40_000, "Transfer", { isTransfer: true }));
  }
  const reports = (preset: "last-12" | "last-3" | "ytd", today: string) => {
    const kept = ROWS.filter((t) => t.date <= today);
    const range = reportRange(resolvePeriod(preset, today), kept.map((t) => t.date).sort()[0], today)!;
    const view = spendingView(reportEntries(kept, accounts, mapping, "expense"), range, true);
    return { dates: formatDateRange(range.from, range.to), average: monthlyAverage(view.totalByMonth, range, today) };
  };

  for (const today of ["2026-12-09", "2026-11-30", "2026-07-01"]) {
    test(`Last 12 months, Last 3 months and This year: the same dates and the same monthly average (read ${today})`, () => {
      const card = (left: ComparisonRangeId, right: ComparisonRangeId) => buildPeriodComparison(source(ROWS.filter((t) => t.date <= today), today), left, right);
      const twelve = card("last-12", "this-year");
      const three = card("last-3", "last-month");
      for (const [side, preset] of [[twelve.left, "last-12"], [three.left, "last-3"], [twelve.right, "ytd"]] as const) {
        const r = reports(preset, today);
        expect(side.period.dates, preset).toBe(r.dates);
        expect(side.period.months, preset).toBe(r.average.months.length);
        expect(side.averages.spendingCents, preset).toBe(r.average.averageCents);
      }
    });
  }

  test("Last 12 months is this month so far plus the 11 whole months before it, and averages only those 11", () => {
    const r = reports("last-12", "2026-12-09");
    expect(r.dates).toBe("Jan 1 to Dec 9, 2026");
    expect(r.average.months).toHaveLength(11);
    expect(r.average.months[10]).toBe("2026-11");
    const c = buildPeriodComparison(source(ROWS.filter((t) => t.date <= "2026-12-09"), "2026-12-09"), "last-12", "last-3");
    expect(c.left.period.dates).toBe("Jan 1 to Dec 9, 2026");
    expect(c.right.period.dates).toBe("Oct 1 to Dec 9, 2026");
    expect(c.left.period.months).toBe(11);
    expect(c.right.period.months).toBe(2);
  });
});
