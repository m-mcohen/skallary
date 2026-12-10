// src/domain/period-comparison.ts
//
// The Dashboard's Compare periods card: any two of seven ranges side by side, as
// monthly averages of spending, income and left over, then each spending line.
//
// The ranges, read on `today`:
//   this-month  the 1st through today
//   last-month  the whole month before
//   last-3/6/12 the 3, 6 or 12 whole months before this month, then this month so far
//               (period.ts lastMonthsRange: the same dates Reports' Last 3 and Last 12 months use)
//   this-year   Jan 1 through today
//   last-year   the whole year before
//
// The average rule is Reports' (report-view.ts completeMonths): a month counts toward the
// average only once it is over, its last day before today. The month so far is in the
// range and its totals but not in the average, so "This year" and "Last 12 months" average
// exactly what Reports averages for the same dates.
//
// A range with no month over yet (this month, or this year in January) is counted so far,
// as one month, and the other side then counts the same days (compare.ts's rule), so a
// partial month is never set against a whole one and never projected to a full one:
//   - against last month or an average: days 1 to today's day of each of its whole months;
//   - this year so far against last year: last year through the same date.
// This year against last year, once a month of this year is over: last year averages the
// same whole months, a year back, so the two are like for like.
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
import { monthSegments, shiftMonths, sumForBaseline, type DateRange } from "./compare";
import { formatDateRange, lastMonthsRange, monthBounds, monthIndex, periodFromIndex, periodOf } from "./period";
import { completeMonths } from "./report-view";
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
  /** One stretch per month counted in the totals, oldest first. */
  ranges: DateRange[];
  /** The stretches the average divides over: the months that are over, or the one month so far. */
  averaged: DateRange[];
  /** Months averaged: the number the averages are divided by. */
  months: number;
  /** True when the range ends in the unfinished month, counted through today. */
  soFar: boolean;
  /** The month so far, YYYY-MM, when it is in the range but left out of the average. */
  notAveraged: string | null;
  /** True when last year counts the same whole months as this year, a year back. */
  sameMonths: boolean;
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

const segments = (range: DateRange): DateRange[] => monthSegments(range).map(({ from, to }) => ({ from, to }));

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
      return segments({ from: `${year}-01-01`, to: today });
    case "last-year":
      return wholeMonths(`${year - 1}-01`, 12);
    default:
      return segments(lastMonthsRange(LAST_N[id]!, today));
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

/** The months of `ranges` that are over on `today` (Reports' rule), YYYY-MM. */
function overMonths(ranges: DateRange[], today: string): Set<string> {
  return ranges.length ? new Set(completeMonths({ from: ranges[0].from, to: ranges[ranges.length - 1].to }, today)) : new Set();
}

/**
 * Both sides' dates on `today`, with the same-days rule applied when one side has no
 * month over yet and the other does. Months before `earliest` (the first transaction's
 * date, when given) are left out.
 */
export function resolveComparisonPeriods(
  left: ComparisonRangeId,
  right: ComparisonRangeId,
  today: string,
  earliest: string | null = null,
): { left: ComparisonPeriod; right: ComparisonPeriod } {
  const day = Number(today.slice(8, 10));
  // The month of the first transaction is kept; only months before it are left out.
  const inRecords = (ranges: DateRange[]) => (earliest == null ? [] : ranges.filter((r) => periodOf(r.from) >= periodOf(earliest.slice(0, 10))));
  // A range with no month over yet, whatever the records hold: this month, or this year in January.
  const soFarOnly = (id: ComparisonRangeId) => overMonths(baseRanges(id, today), today).size === 0;

  const sideOf = (id: ComparisonRangeId, other: ComparisonRangeId): ComparisonPeriod => {
    const base = baseRanges(id, today);
    let ranges = inRecords(base);
    const over = overMonths(base, today);
    let averaged = soFarOnly(id) ? ranges : ranges.filter((r) => over.has(periodOf(r.from)));
    let sameDaysThrough: number | null = null;
    let everyMonth = false;
    let sameMonths = false;
    if (!soFarOnly(id) && soFarOnly(other)) {
      sameDaysThrough = day;
      if (id === "last-year" && other === "this-year") {
        // Last year through the same date: this year so far, a year back.
        averaged = inRecords(baseRanges(other, today).map((r) => ({ from: shiftMonths(r.from, -12, false), to: shiftMonths(r.to, -12, false) })));
      } else {
        averaged = averaged.map((r) => firstDays(r, day));
        everyMonth = averaged.length > 1;
      }
      ranges = averaged;
    } else if (id === "last-year" && other === "this-year" && !soFarOnly(other)) {
      // The same whole months as this year's, a year back.
      const months = [...overMonths(baseRanges(other, today), today)].sort();
      averaged = ranges = inRecords(months.map((m) => monthBounds(periodFromIndex(monthIndex(m) - 12))));
      sameMonths = true;
    }
    const left = ranges.find((r) => !averaged.includes(r));
    return {
      id,
      ranges,
      averaged,
      months: averaged.length,
      soFar: ranges.length > 0 && ranges[ranges.length - 1].to === today,
      notAveraged: left && averaged.length > 0 ? periodOf(left.from) : null,
      sameMonths,
      sameDaysThrough,
      shortened: inRecords(base).length < base.length,
      dates: describe(ranges, sameDaysThrough, everyMonth),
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
    const counted = period.averaged.length === period.ranges.length ? totals : amountsForPeriod(source, period.averaged);
    return { period, totals, averages: average(counted, period.months) };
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
