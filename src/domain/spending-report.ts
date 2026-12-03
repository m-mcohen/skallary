// src/domain/spending-report.ts -- spending against budget for a year so far, as `skl spending`
// prints it. The spent figures are the Budget screen's Year view's own (buildYearView): the
// same prepared rows, the same accounts and the same mapping. Each line's budget for a month is
// what the Budget shows for that month (lineBudget). Last year is the same months a year
// earlier; for the month in progress, through the same day. Pure: today is passed in.
import { buildYearView } from "./budget-year";
import { keyOf, sumRollups, sumsForAverages, type BudgetInputs, type Sums } from "./budget-month";
import { lineBudget, sideOf } from "./budget-income";
import { addMonths } from "./scenario";
import type { Plan } from "./plan-types";

export interface SpendingFigures {
  line: string;
  spentCents: number;
  /** Null with no budget year, or when the line has no budget in any of the months. */
  budgetCents: number | null;
  /** Budget minus spent: below zero is over budget. Null when there is no budget. */
  differenceCents: number | null;
  lastYearCents: number;
}

export interface SpendingMonth {
  month: string;
  spentCents: number;
  budgetCents: number | null;
  differenceCents: number | null;
  lastYearCents: number;
  /** The month in progress: spent so far, and last year through the same day. */
  partial: boolean;
}

export interface SpendingReport {
  year: string;
  today: string;
  budgetYear: { id: string; name: string } | null;
  /** The months counted, oldest first. */
  months: string[];
  /** The last finished month counted; null when none has finished. */
  lastFullMonth: string | null;
  /** The month in progress, counted through this day; null for a finished year. */
  partMonth: { month: string; throughDay: number } | null;
  /** Spending lines, most spent first. */
  lines: SpendingFigures[];
  totals: Omit<SpendingFigures, "line">;
  detail?: { line: string; months: SpendingMonth[]; totals: SpendingFigures };
}

export class SpendingRefused extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function monthsBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let m = start; m <= end; m = addMonths(m, 1)) out.push(m);
  return out;
}

const sumOrNull = (values: (number | null)[]): number | null =>
  values.some((v) => v !== null) ? values.reduce<number>((s, v) => s + (v ?? 0), 0) : null;

function figures(line: string, months: SpendingMonth[]): SpendingFigures {
  const spentCents = months.reduce((s, m) => s + m.spentCents, 0);
  const budgetCents = sumOrNull(months.map((m) => m.budgetCents));
  return { line, spentCents, budgetCents, differenceCents: budgetCents === null ? null : budgetCents - spentCents, lastYearCents: months.reduce((s, m) => s + m.lastYearCents, 0) };
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const here = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = here;
    }
  }
  return row[b.length];
}

/** Up to three names closest to what was asked: names containing it (or inside it) first. */
export function closestNames(asked: string, names: string[]): string[] {
  const a = asked.trim().toLowerCase();
  const score = (name: string) => {
    const n = name.toLowerCase();
    return (n.includes(a) || a.includes(n) ? 0 : 1000) + distance(a, n);
  };
  return [...names].sort((x, y) => score(x) - score(y) || x.localeCompare(y)).slice(0, 3);
}

export function buildSpendingReport(
  input: BudgetInputs & { plan: Plan | null; year: string; today: string; line?: string | null },
): SpendingReport {
  const { plan, year, today } = input;
  const thisMonth = today.slice(0, 7);
  const yearMonths = plan ? monthsBetween(plan.startDate.slice(0, 7), plan.endDate.slice(0, 7)) : monthsBetween(`${year}-01`, `${year}-12`);
  const months = yearMonths.filter((m) => m <= thisMonth);
  if (months.length === 0) throw new SpendingRefused(`${year} has not started yet, so there is no spending to show.`);
  const partMonth = months.includes(thisMonth) ? { month: thisMonth, throughDay: Number(today.slice(8, 10)) } : null;
  const finished = months.filter((m) => m < thisMonth);

  const full = sumRollups(input.prepared, input.accounts, input.mapping);
  const sameDays: Sums | null = partMonth ? sumsForAverages({ prepared: input.prepared, accounts: input.accounts, mapping: input.mapping }, partMonth.throughDay) : null;

  // Spent per line and month: the Year view's cells when there is a budget year, else the same sums.
  const spent = new Map<string, Map<string, number>>();
  if (plan) {
    const view = buildYearView({ ...input, plan, today });
    for (const row of view.sections.filter((s) => s.id !== "income").flatMap((s) => s.rows)) {
      spent.set(row.line, new Map(row.cells.filter((c) => c.state !== "future").map((c) => [c.month, c.cents ?? 0])));
    }
  } else {
    for (const [k, byMonth] of full) {
      const line = k.slice(k.indexOf("|") + 1);
      if (k.startsWith("spending|") && sideOf(line) === "spending") spent.set(line, byMonth);
    }
  }

  const monthsOf = (line: string): SpendingMonth[] => {
    const k = keyOf("spending", line);
    return months.map((month) => {
      const spentCents = spent.get(line)?.get(month) ?? 0;
      const budgetCents = plan ? lineBudget(input, line, "spending", month).cents : null;
      const lastYear = (month === partMonth?.month ? sameDays : full)?.get(k)?.get(addMonths(month, -12)) ?? 0;
      return { month, spentCents, budgetCents, differenceCents: budgetCents === null ? null : budgetCents - spentCents, lastYearCents: lastYear, partial: month === partMonth?.month };
    });
  };

  const names = [...spent.keys()];
  const lines = names
    .map((name) => figures(name, monthsOf(name)))
    .filter((f) => f.spentCents !== 0 || (f.budgetCents ?? 0) !== 0 || f.lastYearCents !== 0)
    .sort((a, b) => b.spentCents - a.spentCents || a.line.localeCompare(b.line));
  const budgetTotal = sumOrNull(lines.map((l) => l.budgetCents));
  const spentTotal = lines.reduce((s, l) => s + l.spentCents, 0);
  const report: SpendingReport = {
    year,
    today,
    budgetYear: plan ? { id: plan.id, name: plan.name } : null,
    months,
    lastFullMonth: finished.length ? finished[finished.length - 1] : null,
    partMonth,
    lines,
    totals: { spentCents: spentTotal, budgetCents: budgetTotal, differenceCents: budgetTotal === null ? null : budgetTotal - spentTotal, lastYearCents: lines.reduce((s, l) => s + l.lastYearCents, 0) },
  };

  if (input.line != null) {
    const asked = input.line.trim();
    const match = names.find((n) => n.toLowerCase() === asked.toLowerCase());
    if (!match) {
      const near = closestNames(asked, lines.length ? lines.map((l) => l.line) : names);
      throw new SpendingRefused(`No spending line named "${asked}" in ${year}.${near.length ? ` The closest: ${near.join(", ")}.` : ""}`, 404);
    }
    const detail = monthsOf(match);
    report.detail = { line: match, months: detail, totals: figures(match, detail) };
  }
  return report;
}
