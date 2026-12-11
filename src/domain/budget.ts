import type { BudgetLine } from "./plan-types";

/**
 * The usual month at `month`:
 * each line's amount in force that month, with the user's changes (rows of origin "change")
 * counted and a real one-month amount left out. The one place the rule lives. Salary
 * needed, Take-home needed, Monthly budget, the What if ladder and its statements, Check
 * a salary and the verdict price these, so a one-month amount and a big month never move
 * them, and "from October on, something changed" does. Returned as every-month rows
 * (period null). The Forecast, the Budget screen and the Dashboard's budget against
 * actual read real months through resolveMonthlyPlan on all the lines.
 */
export function usualMonthLines(lines: BudgetLine[], month: string): BudgetLine[] {
  // An every-month row may arrive as period "" (the database's spelling); resolveMonthlyPlan reads null.
  const kept = lines
    .filter((l) => l.period === null || l.period === "" || l.origin === "change")
    .map((l) => (l.period === "" ? { ...l, period: null } : l));
  return [...new Set(kept.map((l) => l.planningCategory))].map((cat) => {
    const dflt = kept.find((l) => l.planningCategory === cat && l.period === null);
    return {
      planId: (dflt ?? kept.find((l) => l.planningCategory === cat))!.planId,
      planningCategory: cat,
      period: null,
      amountCents: resolveMonthlyPlan(kept, cat, month),
      ...(dflt?.source ? { source: dflt.source } : {}),
    };
  });
}

export function resolveMonthlyPlan(lines: BudgetLine[], planningCategory: string, period: string): number {
  const forCat = lines.filter((l) => l.planningCategory === planningCategory);
  const override = forCat.find((l) => l.period === period);
  if (override) return override.amountCents;
  const dflt = forCat.find((l) => l.period === null);
  return dflt ? dflt.amountCents : 0;
}

export function plannedCategories(lines: BudgetLine[]): string[] {
  return [...new Set(lines.map((l) => l.planningCategory))];
}

/** The lines with a positive amount in force for `month`: an every-month amount unless that month has its own, so a $0 usual line with a one-month amount elsewhere does not count. */
export function linesPlannedForMonth(lines: BudgetLine[], month: string): string[] {
  return plannedCategories(lines).filter((c) => resolveMonthlyPlan(lines, c, month) > 0);
}

/** The lines with a positive amount in force in any month of `year` ("YYYY"): the whole-year view, for a quarterly or yearly charge that lands in only some months. */
export function linesPlannedInYear(lines: BudgetLine[], year: string): string[] {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  return plannedCategories(lines).filter((c) => months.some((m) => resolveMonthlyPlan(lines, c, m) > 0));
}

/** Categories a yearly bill (still in use, with an amount) or a yearly-bill/raise row in `year` plans money for. */
export function yearlyPlannedCategories(
  bills: { planningCategory: string; amountCents: number | null; archivedAt: string | null }[],
  bigMonths: { planningCategory: string; month: string; amountCents: number }[],
  year: string
): string[] {
  const out = new Set<string>();
  for (const b of bills) if (!b.archivedAt && (b.amountCents ?? 0) > 0) out.add(b.planningCategory);
  for (const b of bigMonths) if (b.month.startsWith(`${year}-`) && b.amountCents > 0) out.add(b.planningCategory);
  return [...out];
}

/** Whether the plan has ordinary budget lines of its own: a spending line with an amount. Yearly-bill shares and big months do not count. */
export function hasOrdinarySpendingLines(lines: BudgetLine[], isSpending: (name: string) => boolean): boolean {
  return lines.some((l) => l.amountCents > 0 && isSpending(l.planningCategory));
}
