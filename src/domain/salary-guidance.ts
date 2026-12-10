// src/domain/salary-guidance.ts -- the words beside a salary's start month. Settings, Salary records the
// pay you get now; a later start month is allowed, and the Forecast counts no pay before it (its
// arithmetic in cash-forecast.ts is unchanged). These notes say so, and point a new job to What if.
//
// Pure: today is passed in.
import { formatPeriodLabel, monthIndex, periodFromIndex, periodOf } from "./period";

/** Setup's note when the start month chosen is a later month. */
export const NEW_JOB_SETUP_NOTE = "Starting a new job? Keep your current pay here and add the new job as a what-if.";

/** True when pay from this month has not started yet on `today`. */
export function startsLater(fromPeriod: string, today: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(fromPeriod) && fromPeriod > periodOf(today);
}

/** The month after today's, YYYY-MM. */
export function nextMonth(today: string): string {
  return periodFromIndex(monthIndex(periodOf(today)) + 1);
}

const countedFrom = (fromPeriod: string) => `This salary is counted starting in ${formatPeriodLabel(fromPeriod)}.`;

/** The note for a salary that starts in a later month; null when it is already being paid. */
export function futureSalaryNote(fromPeriod: string, today: string): string | null {
  if (!startsLater(fromPeriod, today)) return null;
  return `${countedFrom(fromPeriod)} If you are paid now, enter your current pay and add the new job as a what-if.`;
}

/** Setup's version of the same note: the start month, then the design's one setup line (said once, not twice). */
export function futureSalarySetupNote(fromPeriod: string, today: string): string | null {
  if (!startsLater(fromPeriod, today)) return null;
  return `${countedFrom(fromPeriod)} ${NEW_JOB_SETUP_NOTE}`;
}
