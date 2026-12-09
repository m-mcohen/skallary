// src/domain/period-comparison.ts
//
// The Dashboard's Compare periods card: any two of seven ranges side by side, as
// monthly averages of spending, income and left over, then each spending line.
//
// The ranges, read on `today`:
//   this-month  the 1st through today
//   last-month  the whole month before
//   last-3/6/12 the 3, 6 or 12 whole months before this month
//   this-year   Jan 1 through today
//   last-year   the whole year before
//
// The same-days rule (compare.ts): a range that ends in the unfinished month counts
// that month only "so far", and the other side then counts the same days, so a
// partial month is never set against a whole one and never projected to a full one:
//   - this year so far against last year: last year through the same date;
//   - on a month's last day this month is whole, but this year is still so far until
//     Dec 31: last year then counts the same whole months, and no other range is cut;
//   - a one-month side so far (this month, or this year in January): days 1 to today's
//     day of every month on the other side (the 3- and 12-month averages' rule);
//   - this year so far over several months against another range: that range's last
//     month counts days 1 to today's day; its earlier months stay whole.
// A day a shorter month lacks is clamped to its last day (no Feb 30).
//
// Months before the records begin are left out, never counted as zero: a range keeps
// the month of the earliest transaction and every month after it, so a year that
// begins mid-January totals what skl spending totals for it. With no such month on
// either side there is nothing to compare. A month
// inside the records with no spending counts as a month of zero.
//
// Every figure goes through sumForBaseline, so it counts what every other figure
// counts: transfers, accounts left out of spending, and the charity pot's own rows
// stay out; refunds lower their line. An average is the total over the range's
// months divided by the number of months, rounded once.
//
// Pure: today is passed in.
import { isMonthEnd, monthSegments, shiftMonths, sumForBaseline, type DateRange } from "./compare";
import { formatDateRange, monthBounds, monthIndex, periodFromIndex, periodOf } from "./period";
import type { MonthSource } from "./dashboard-month";

export type ComparisonRangeId = "this-month" | "last-month" | "last-3" | "last-6" | "last-12" | "this-year" | "last-year";

/** In the order the pickers list them. */
export const COMPARISON_RANGES: { id: ComparisonRangeId; label: string }[] = [
  { id: "this-month", label: "This month" },
  { id: "last-month", label: "Last month" },
  { id: "last-3", label: "Last 3 months" },
  { id: "last-6", label: "Last 6 months" },
  { id: "last-12", label: "Last 12 months" },
  { id: "this-year", label: "This year" },
  { id: "last-year", label: "Last year" },
];

export interface ComparisonPeriod {
  id: ComparisonRangeId;
  /** One stretch per month counted, oldest first. */
  ranges: DateRange[];
  /** Months counted: the number the totals are divided by. */
  months: number;
  /** True when the range ends in the unfinished month, counted through today. */
  soFar: boolean;
  /** Set when this side counts only days 1 to this day of a month to match a side "so far". */
  sameDaysThrough: number | null;
  /** True when months before the records begin were left out. */
  shortened: boolean;
  /** The dates counted, in words: "Sep 1 to Nov 30, 2026". */
  dates: string;
}

export interface PeriodAmounts {
  spendingCents: number;
  incomeCents: number;
  leftOverCents: number;
  /** Spending by line. A line with more refunds than purchases is below zero. */
  byLine: Record<string, number>;
}

export interface ComparisonSide {
  period: ComparisonPeriod;
  /** Over the whole period. */
  totals: PeriodAmounts;
  /** A month: each total divided by the months counted. */
  averages: PeriodAmounts;
}

export interface ComparisonLine {
  line: string;
  leftCents: number;
  rightCents: number;
  /** Right minus left. */
  differenceCents: number;
}

export interface PeriodComparison {
  /** False when either side has no month inside the records: "No earlier data to compare." */
  available: boolean;
  left: ComparisonSide;
  right: ComparisonSide;
  /** Right minus left, on the monthly averages. */
  difference: { spendingCents: number; incomeCents: number; leftOverCents: number };
  /** Every spending line on either side, largest difference first, then by name. */
  lines: ComparisonLine[];
}

const LAST_N: Partial<Record<ComparisonRangeId, number>> = { "last-3": 3, "last-6": 6, "last-12": 12 };

function wholeMonths(first: string, count: number): DateRange[] {
  const out: DateRange[] = [];
  for (let i = 0; i < count; i++) out.push(monthBounds(periodFromIndex(monthIndex(first) + i)));
  return out;
}

/** The range as it reads on `today`, before any same-days matching: one stretch per month. */
function baseRanges(id: ComparisonRangeId, today: string): DateRange[] {
  const thisMonth = periodOf(today);
  const idx = monthIndex(thisMonth);
  const year = Number(today.slice(0, 4));
  switch (id) {
    case "this-month":
      return [{ from: `${thisMonth}-01`, to: today }];
    case "last-month":
      return wholeMonths(periodFromIndex(idx - 1), 1);
    case "this-year":
      return monthSegments({ from: `${year}-01-01`, to: today }).map(({ from, to }) => ({ from, to }));
    case "last-year":
      return wholeMonths(`${year - 1}-01`, 12);
    default: {
      const n = LAST_N[id]!;
      return wholeMonths(periodFromIndex(idx - n), n);
    }
  }
}

/** Days 1 to `day` of the month a stretch is in, clamped to that month's last day. */
function firstDays(range: DateRange, day: number): DateRange {
  const bounds = monthBounds(periodOf(range.from));
  const last = Number(bounds.to.slice(8));
  return { from: bounds.from, to: `${periodOf(range.from)}-${String(Math.min(day, last)).padStart(2, "0")}` };
}

function describe(ranges: DateRange[], sameDaysThrough: number | null, everyMonth: boolean): string {
  if (ranges.length === 0) return "No months in your records";
  const span = formatDateRange(ranges[0].from, ranges[ranges.length - 1].to);
  return everyMonth && sameDaysThrough !== null && ranges.length > 1 ? `Days 1 to ${sameDaysThrough} of each month, ${span}` : span;
}

/**
 * Both sides' dates on `today`, with the same-days rule applied when one side ends
 * "so far" and the other does not. Months before `earliest` (the first transaction's
 * date, when given) are left out.
 */
export function resolveComparisonPeriods(
  left: ComparisonRangeId,
  right: ComparisonRangeId,
  today: string,
  earliest: string | null = null,
): { left: ComparisonPeriod; right: ComparisonPeriod } {
  // The month and the year finish separately: on Feb 28 this month is whole but this
  // year is still so far; only on Dec 31 is the year finished.
  const monthSoFar = !isMonthEnd(today);
  const yearSoFar = today.slice(5, 10) !== "12-31";
  const partial = (id: ComparisonRangeId) => (id === "this-month" && monthSoFar) || (id === "this-year" && yearSoFar);
  const day = Number(today.slice(8, 10));

  const sideOf = (id: ComparisonRangeId, other: ComparisonRangeId): ComparisonPeriod => {
    let ranges = baseRanges(id, today);
    let sameDaysThrough: number | null = null;
    let everyMonth = false;
    if (!partial(id) && partial(other)) {
      const otherRanges = baseRanges(other, today);
      sameDaysThrough = day;
      if (other === "this-year" && id === "last-year") {
        // Last year through the same date: each month of this year so far, a year back.
        // A whole month (every month but an unfinished last one) maps to a whole month.
        ranges = otherRanges.map((r, i) => ({
          from: shiftMonths(r.from, -12, false),
          to: shiftMonths(r.to, -12, i < otherRanges.length - 1 || !monthSoFar),
        }));
      } else if (!monthSoFar) {
        // This year so far in whole months against another range of whole months: nothing to cut.
        sameDaysThrough = null;
      } else if (otherRanges.length === 1) {
        ranges = ranges.map((r) => firstDays(r, day));
        everyMonth = true;
      } else {
        ranges = ranges.map((r, i) => (i === ranges.length - 1 ? firstDays(r, day) : r));
      }
    }
    // The month of the first transaction is kept; only months before it are left out.
    const kept = earliest == null ? [] : ranges.filter((r) => periodOf(r.from) >= periodOf(earliest.slice(0, 10)));
    return {
      id,
      ranges: kept,
      months: kept.length,
      soFar: partial(id),
      sameDaysThrough,
      shortened: kept.length < ranges.length,
      dates: describe(kept, sameDaysThrough, everyMonth),
    };
  };

  return { left: sideOf(left, right), right: sideOf(right, left) };
}

/** What a set of dates counted, through the same arithmetic as every other figure. */
export function amountsForPeriod(source: Pick<MonthSource, "prepared" | "accounts" | "mapping">, ranges: DateRange[]): PeriodAmounts {
  const sums = sumForBaseline(source.prepared, source.accounts, source.mapping, { ranges, divideBy: 1 });
  const byLine: Record<string, number> = {};
  for (const [key, cents] of sums.byCategory) if (key.startsWith("expense|")) byLine[key.slice("expense|".length)] = cents;
  return {
    spendingCents: sums.expenseCents,
    incomeCents: sums.incomeCents + sums.investmentIncomeCents,
    leftOverCents: sums.netCents,
    byLine,
  };
}

function average(totals: PeriodAmounts, months: number): PeriodAmounts {
  const avg = (cents: number) => (months > 0 ? Math.round(cents / months) : 0);
  return {
    spendingCents: avg(totals.spendingCents),
    incomeCents: avg(totals.incomeCents),
    leftOverCents: avg(totals.leftOverCents),
    byLine: Object.fromEntries(Object.entries(totals.byLine).map(([line, cents]) => [line, avg(cents)])),
  };
}

/** The two ranges compared, read on the source's today. Right minus left is the difference. */
export function buildPeriodComparison(source: MonthSource, left: ComparisonRangeId, right: ComparisonRangeId): PeriodComparison {
  const earliest = source.prepared.reduce<string | null>((min, t) => (min == null || t.date < min ? t.date : min), null);
  const periods = resolveComparisonPeriods(left, right, source.today, earliest);
  const side = (period: ComparisonPeriod): ComparisonSide => {
    const totals = amountsForPeriod(source, period.ranges);
    return { period, totals, averages: average(totals, period.months) };
  };
  const l = side(periods.left);
  const r = side(periods.right);
  const names = [...new Set([...Object.keys(l.averages.byLine), ...Object.keys(r.averages.byLine)])];
  const lines = names
    .map((line) => {
      const leftCents = l.averages.byLine[line] ?? 0;
      const rightCents = r.averages.byLine[line] ?? 0;
      return { line, leftCents, rightCents, differenceCents: rightCents - leftCents };
    })
    .filter((x) => x.leftCents !== 0 || x.rightCents !== 0)
    .sort((a, b) => Math.abs(b.differenceCents) - Math.abs(a.differenceCents) || a.line.localeCompare(b.line));
  return {
    available: l.period.months > 0 && r.period.months > 0,
    left: l,
    right: r,
    difference: {
      spendingCents: r.averages.spendingCents - l.averages.spendingCents,
      incomeCents: r.averages.incomeCents - l.averages.incomeCents,
      leftOverCents: r.averages.leftOverCents - l.averages.leftOverCents,
    },
    lines,
  };
}
