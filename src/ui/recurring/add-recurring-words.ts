// src/ui/recurring/add-recurring-words.ts -- the sentences "Add a recurring charge" shows under its fields,
// saying where the charge will show and when, and the checks its "Not in my spending yet" form makes
// before anything is saved.
import { formatCents, parseDollarsToCents } from "../../domain/money";
import { formatShortDate, monthBounds } from "../../domain/period";
import { nextDate, type Cadence } from "../../domain/recurring";
import { recurringTabFor } from "../../domain/recurring-tabs";
import { isCalendarDate, ordinalDay } from "../../domain/expected-charges";
import { MONTH_NAMES } from "../yearly/words";

/** "Recurring: Monthly" or "Recurring: Yearly": the tab a charge of this rhythm shows on. */
export function tabName(cadence: Cadence): string {
  return recurringTabFor(cadence) === "yearly" ? "Recurring: Yearly" : "Recurring: Monthly";
}

/** One piece of a result sentence; `strong` pieces are shown in bold. */
export interface Words { text: string; strong?: boolean }

/** From my spending: where the charge will show, and when the next one is expected. */
export function spendingResult(name: string, lastPaid: string, cadence: Cadence, today: string): Words[] {
  const next = nextDate(lastPaid, cadence);
  const head: Words[] = [{ text: `${name} will show under ` }, { text: tabName(cadence), strong: true }];
  // A date before this month is one the Recurring screen names as missed.
  if (next < monthBounds(today.slice(0, 7)).from) {
    return [...head, { text: `. Its next charge was due about ${formatShortDate(next, today)}, so it shows as missed until a new one comes in.` }];
  }
  return [...head, { text: `, next expected about ${formatShortDate(next, today)}.` }];
}

/** "January", or "January 2028" when that is more than a year away or already past this year. */
function startWords(firstPayment: string, today: string): string {
  const name = MONTH_NAMES[Number(firstPayment.slice(5, 7)) - 1];
  const months = (Number(firstPayment.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(firstPayment.slice(5, 7)) - Number(today.slice(5, 7));
  return months >= 0 && months < 12 ? name : `${name} ${firstPayment.slice(0, 4)}`;
}

/** Not in my spending yet: where the charge will show, how much, when, and what happens when it is paid. */
export function expectedResult(name: string, amountCents: number, firstPayment: string, cadence: "monthly" | "annual", today: string): Words[] {
  const amount = formatCents(amountCents);
  if (cadence === "annual") {
    const month = MONTH_NAMES[Number(firstPayment.slice(5, 7)) - 1];
    return [
      { text: `${name} will show under ` }, { text: "Recurring: Yearly", strong: true },
      { text: ` as a yearly bill, ${amount} due each ${month}, the first in ${month} ${firstPayment.slice(0, 4)}. When a payment to ${name} comes in, it is marked paid.` },
    ];
  }
  return [
    { text: `${name} will show under ` }, { text: "Recurring: Monthly", strong: true }, { text: " as " }, { text: "expected", strong: true },
    { text: `, ${amount} due about the ${ordinalDay(Number(firstPayment.slice(8, 10)))}, starting ${startWords(firstPayment, today)}. When a charge from ${name} of about ${amount} comes in, it joins this one.` },
  ];
}

export interface ExpectedFormValues {
  name: string;
  /** As typed. */
  amount: string;
  line: string;
  /** "" for any account. */
  accountId: string;
  /** YYYY-MM-DD as the date box gives it; "" when empty. */
  firstPayment: string;
}

export type CheckedExpected = { label: string; amountCents: number; planningCategory: string; accountId: string | null; firstPayment: string };

/**
 * The form's values ready to save, or the first thing to fix in plain words. `keep` is a first
 * payment that may stay as it is even though it has passed (an edit that does not move it).
 */
export function checkExpectedForm(v: ExpectedFormValues, today: string, keep: string | null = null): CheckedExpected | string {
  const label = v.name.trim();
  if (!label) return "Enter the name, as it will show on your statement.";
  let amountCents = 0;
  try {
    amountCents = v.amount.trim() ? parseDollarsToCents(v.amount) : 0;
  } catch {
    amountCents = 0;
  }
  if (amountCents <= 0) return "Enter an amount above zero, like 45 or 45.00.";
  if (!v.line) return "Pick a budget line.";
  if (!isCalendarDate(v.firstPayment)) return "Pick the date of the first payment.";
  if (v.firstPayment < today && v.firstPayment !== keep) return "The first payment is in the past. Pick today or a later date.";
  return { label, amountCents, planningCategory: v.line, accountId: v.accountId || null, firstPayment: v.firstPayment };
}

/** The amount typed, in cents, or 0 while it cannot be read. */
export function typedCents(amount: string): number {
  try {
    const cents = parseDollarsToCents(amount);
    return cents > 0 ? cents : 0;
  } catch {
    return 0;
  }
}
