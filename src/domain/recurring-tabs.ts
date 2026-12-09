// src/domain/recurring-tabs.ts -- which Recurring tab shows a charge. Weekly, every-two-weeks and
// monthly charges are on Monthly; quarterly and yearly charges are on Yearly. Every charge is on
// exactly one tab, so splitting the list changes no count and no total.
import type { Cadence, RecurringSeries } from "./recurring";

export type RecurringTab = "monthly" | "yearly";

export function recurringTabFor(cadence: Cadence): RecurringTab {
  return cadence === "quarterly" || cadence === "annual" ? "yearly" : "monthly";
}

/** The charges that belong on one tab. */
export function seriesForTab<T extends Pick<RecurringSeries, "cadence">>(series: readonly T[], tab: RecurringTab): T[] {
  return series.filter((s) => recurringTabFor(s.cadence) === tab);
}
