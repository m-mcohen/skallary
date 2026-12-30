// src/domain/expected-charges.ts
//
// Charges the household expects every month but has not paid yet: a new gym, a new phone plan,
// a bill that starts next month. Added under "Add a recurring charge", "Not in my spending
// yet", and stored in expected_charges (migration 0204).
//
// On Recurring: Monthly an expected charge shows in each month from its start month on, and
// counts in the month's remaining due until a payment for it comes in. A payment counts when a
// spending transaction that month has the same shown merchant name (any capitals), an amount
// within 10% of the expected one, and the same account when one was given. Once the recurring
// finder has a real series for the same name (and account, when given), the expected charge is
// no longer shown, so nothing is counted twice.
//
// Pure: today is a parameter.
import { merchantOf, shownName, type RenameMap } from "./merchants";
import { monthBounds } from "./period";
import { isBillCandidate, type RecurringSeries } from "./recurring";
import type { RecurringMonth } from "./recurring-month";
import { ruleKeyFor } from "./rules";
import type { NormalizedTxn } from "./types";

export interface ExpectedCharge {
  id: number;
  /** The name, as the charge is expected to show on a statement, such as "Northgate Fitness". */
  label: string;
  /** Positive cents expected each month. */
  amountCents: number;
  /** The spending line it belongs to. */
  planningCategory: string;
  /** The account it will be paid from; null for any account. */
  accountId: string | null;
  /** 1 to 31; a shorter month uses its last day. */
  dayOfMonth: number;
  /** YYYY-MM: the first month it is expected. */
  startMonth: string;
  createdAt: string;
  archivedAt: string | null;
}

export type ExpectedChargeFields = Pick<ExpectedCharge, "label" | "amountCents" | "planningCategory" | "accountId" | "dayOfMonth" | "startMonth">;

/** How far a payment may be from the expected amount and still count: 10%, either way, inclusive. */
export const EXPECTED_AMOUNT_TOLERANCE = 0.1;

const pad = (n: number) => String(n).padStart(2, "0");

/** Whether `date` is a real calendar date written YYYY-MM-DD. */
export function isCalendarDate(date: unknown): date is string {
  if (typeof date !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/**
 * A charge as the screen sends it, or the plain-words reason it is refused. The first payment
 * arrives as a date; it is kept as its month and its day of the month.
 */
export function validateExpectedCharge(input: unknown): ExpectedChargeFields | string {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const label = text(raw.label).slice(0, 200);
  if (!label) return "Name the charge, as it will show on your statement.";
  const amountCents = raw.amountCents;
  if (typeof amountCents !== "number" || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
    return "Enter an amount above zero, like 45 or 45.00.";
  }
  const planningCategory = text(raw.planningCategory);
  if (!planningCategory) return "Pick a budget line.";
  if (raw.accountId != null && !text(raw.accountId)) return "Pick an account, or leave Paid from empty for any account.";
  if (!isCalendarDate(raw.firstPayment)) return "Pick the date of the first payment.";
  const first = raw.firstPayment as string;
  return {
    label,
    amountCents,
    planningCategory,
    accountId: text(raw.accountId) || null,
    dayOfMonth: Number(first.slice(8, 10)),
    startMonth: first.slice(0, 7),
  };
}

/** The first payment's date, as the form shows it: the start month on its day, or that month's last day. */
export function firstPaymentOf(c: Pick<ExpectedCharge, "dayOfMonth" | "startMonth">): string {
  return dueDateIn(c, c.startMonth);
}

/** The day a charge is due in `month`: its day of the month, or the month's last day when the month is shorter. */
export function dueDateIn(c: Pick<ExpectedCharge, "dayOfMonth">, month: string): string {
  const last = Number(monthBounds(month).to.slice(8, 10));
  return `${month}-${pad(Math.min(c.dayOfMonth, last))}`;
}

/** Whether a payment of `amountCents` (either sign) is within 10% of the expected amount. */
export function nearExpected(amountCents: number, expectedCents: number): boolean {
  // Whole cents compared, so a boundary such as $49.50 on $45.00 is not lost to rounding.
  return Math.abs(Math.abs(amountCents) - expectedCents) * 10 <= expectedCents;
}

const nameKey = (name: string) => name.trim().toLowerCase();

/** Whether a transaction is shown under the charge's name: its shown merchant name, or its bank name, in any capitals. */
export function sameName(t: NormalizedTxn, label: string, renames: RenameMap): boolean {
  const name = nameKey(label);
  return nameKey(merchantOf(t, renames)) === name || ruleKeyFor(t) === name;
}

/** The payment for a charge in `month`, the earliest that counts, or null. */
export function paymentIn(
  c: ExpectedCharge,
  month: string,
  txns: NormalizedTxn[],
  mapping: Record<string, string>,
  renames: RenameMap
): NormalizedTxn | null {
  const { from, to } = monthBounds(month);
  const found = txns
    .filter(
      (t) =>
        t.date >= from &&
        t.date <= to &&
        isBillCandidate(t, mapping) &&
        (c.accountId == null || t.accountId === c.accountId) &&
        nearExpected(t.amountCents, c.amountCents) &&
        sameName(t, c.label, renames)
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.sourceTransactionId.localeCompare(b.sourceTransactionId));
  return found[0] ?? null;
}

/**
 * Whether the recurring finder already has a series for this charge: monthly, the same name, on its account when one
 * was given, and either near the expected amount or begun after the charge was added (the amount entered was a guess).
 * A store can have more than one: a yearly membership, or a monthly plan already being paid at another price, does
 * not stand in for the new charge.
 */
export function coveredBySeries(c: ExpectedCharge, series: RecurringSeries[], renames: RenameMap): boolean {
  const name = nameKey(c.label);
  return series.some(
    (s) =>
      s.cadence === "monthly" &&
      (s.charges.some((p) => nearExpected(p.amountCents, c.amountCents)) || s.charges[0]?.date >= c.createdAt.slice(0, 10)) &&
      (c.accountId == null || s.accountIds.includes(c.accountId)) &&
      (s.key === name || nameKey(s.label) === name || nameKey(shownName(s.label, renames)) === name)
  );
}

export type ExpectedStatus = "paid" | "not-seen" | "upcoming";

export interface ExpectedMonthItem {
  charge: ExpectedCharge;
  status: ExpectedStatus;
  /** The payment's date when paid; otherwise the day it is due. */
  date: string;
  /** Positive cents: the payment when paid, else the expected amount. */
  amountCents: number;
}

export interface ExpectedMonthInputs {
  /** YYYY-MM */
  month: string;
  /** YYYY-MM-DD */
  today: string;
  /** Prepared transactions (pipeline.ts). */
  txns: NormalizedTxn[];
  mapping: Record<string, string>;
  renames: RenameMap;
  /** The recurring finder's series, the user's marks applied. */
  series: RecurringSeries[];
}

/** The expected charges that show in one month, still to come by date first, then paid by date. */
export function expectedForMonth(charges: ExpectedCharge[], { month, today, txns, mapping, renames, series }: ExpectedMonthInputs): ExpectedMonthItem[] {
  const toCome: ExpectedMonthItem[] = [];
  const paid: ExpectedMonthItem[] = [];
  for (const c of charges) {
    if (c.archivedAt || month < c.startMonth) continue;
    if (coveredBySeries(c, series, renames)) continue;
    const payment = paymentIn(c, month, txns, mapping, renames);
    if (payment) {
      paid.push({ charge: c, status: "paid", date: payment.date, amountCents: Math.abs(payment.amountCents) });
      continue;
    }
    const due = dueDateIn(c, month);
    toCome.push({ charge: c, status: due < today ? "not-seen" : "upcoming", date: due, amountCents: c.amountCents });
  }
  const byDate = (a: ExpectedMonthItem, b: ExpectedMonthItem) => a.date.localeCompare(b.date) || a.charge.label.localeCompare(b.charge.label);
  return [...toCome.sort(byDate), ...paid.sort(byDate)];
}

/** A month's figures with its expected charges counted: paid ones in Paid, the rest in Remaining due. */
export function withExpected(month: RecurringMonth, items: ExpectedMonthItem[]): Pick<RecurringMonth, "expectedCents" | "paidCents" | "remainingCents"> {
  const sum = (status: (s: ExpectedStatus) => boolean) => items.filter((i) => status(i.status)).reduce((t, i) => t + i.amountCents, 0);
  const paidCents = month.paidCents + sum((s) => s === "paid");
  const remainingCents = month.remainingCents + sum((s) => s !== "paid");
  return { expectedCents: paidCents + remainingCents, paidCents, remainingCents };
}

/** "1st", "2nd", "3rd", "5th", "21st", "31st". */
export function ordinalDay(day: number): string {
  const tens = day % 100;
  if (tens >= 11 && tens <= 13) return `${day}th`;
  return `${day}${day % 10 === 1 ? "st" : day % 10 === 2 ? "nd" : day % 10 === 3 ? "rd" : "th"}`;
}
