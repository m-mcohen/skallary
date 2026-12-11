// src/domain/merchant-report.ts -- the figures behind `skl merchants` and `skl transactions`.
// What counts as spending is decided only by reportEntries (report-view.ts); this file ranks,
// narrows and lists those same rows, and words the period and the names a person types. Pure:
// today is passed in.
import { byMerchant, entriesIn, shareText, spendingView, type DateRange, type ReportRow } from "./report-view";
import { merchantFigures } from "./merchants";
import { closestNames, SpendingRefused } from "./spending-report";
import { formatPeriodLabel, monthBounds } from "./period";
import type { Account, NormalizedTxn } from "./types";

export interface PeriodQuery { month?: string; year?: string; from?: string; to?: string }

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 10000;

/** True when the text is a real calendar date, YYYY-MM-DD. */
function isDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** The days a question covers. With none of month, year, from and to given, the fallback's current year or month. */
export function answerRange(q: PeriodQuery, fallback: "year" | "month", today: string): DateRange {
  const given = [q.month !== undefined, q.year !== undefined, q.from !== undefined || q.to !== undefined].filter(Boolean).length;
  if (given > 1) throw new SpendingRefused("Choose one of --month, --year, or --from with --to.");
  if (q.month !== undefined) {
    const m = /^(\d{4})-(\d{2})$/.exec(q.month);
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new SpendingRefused("Give the month as YYYY-MM, such as 2026-03.");
    return monthBounds(q.month);
  }
  if (q.year !== undefined) {
    if (!/^\d{4}$/.test(q.year)) throw new SpendingRefused("Give the year as four digits, such as 2026.");
    return { from: `${q.year}-01-01`, to: `${q.year}-12-31` };
  }
  if (q.from !== undefined || q.to !== undefined) {
    if (q.from === undefined || q.to === undefined || !isDate(q.from) || !isDate(q.to)) {
      throw new SpendingRefused("Give both --from and --to as YYYY-MM-DD, such as --from 2026-03-01 --to 2026-03-15.");
    }
    if (q.from > q.to) throw new SpendingRefused("--from must not be after --to.");
    return { from: q.from, to: q.to };
  }
  if (fallback === "year") return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  return monthBounds(today.slice(0, 7));
}

/** The period in words: "March 2026", "2026", or "2026-03-01 to 2026-03-15"; " so far" while today falls inside it. */
export function periodWords(range: DateRange, today: string): string {
  const month = range.from.slice(0, 7);
  const bounds = monthBounds(month);
  let words: string;
  if (range.from === bounds.from && range.to === bounds.to) words = formatPeriodLabel(month);
  else if (range.from === `${range.from.slice(0, 4)}-01-01` && range.to === `${range.from.slice(0, 4)}-12-31`) words = range.from.slice(0, 4);
  else words = `${range.from} to ${range.to}`;
  return today >= range.from && today < range.to ? `${words} so far` : words;
}

/** The --limit a person typed: a whole number from 1 to MAX_LIMIT, or the default when none. */
export function limitFrom(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return DEFAULT_LIMIT;
  const text = String(raw).trim();
  const n = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) throw new SpendingRefused(`Give --limit as a whole number from 1 to ${MAX_LIMIT}, such as 200.`);
  return n;
}

/** The merchant a person meant: the name exactly as typed, else the one name equal ignoring case, else the one name containing the words. */
export function resolveMerchant(asked: string, names: string[]): string {
  const pool = [...new Set(names)];
  if (pool.length === 0) throw new SpendingRefused("No transactions in the app yet.", 404);
  const typed = asked.trim();
  if (pool.includes(typed)) return typed;
  const a = typed.toLowerCase();
  const sameIgnoringCase = pool.filter((n) => n.toLowerCase() === a).sort();
  if (sameIgnoringCase.length === 1) return sameIgnoringCase[0];
  if (sameIgnoringCase.length > 1) throw new SpendingRefused(`Several merchants match "${asked}": ${sameIgnoringCase.join(", ")}. Use one full name.`, 404);
  const containing = pool.filter((n) => n.toLowerCase().includes(a)).sort((x, y) => x.localeCompare(y));
  if (containing.length === 1) return containing[0];
  if (containing.length > 1) {
    const shown = containing.slice(0, 5).join(", ");
    const more = containing.length > 5 ? ` and ${containing.length - 5} more` : "";
    throw new SpendingRefused(`Several merchants match "${asked}": ${shown}${more}. Use one full name.`, 404);
  }
  throw new SpendingRefused(`No merchant named "${asked}". The closest: ${closestNames(asked, pool).join(", ")}.`, 404);
}

/** The budget line a person meant: exact name, any case. */
export function resolveLine(asked: string, lines: string[]): string {
  if (lines.length === 0) throw new SpendingRefused("No spending in the app yet.", 404);
  const a = asked.trim().toLowerCase();
  const exact = lines.find((l) => l.toLowerCase() === a);
  if (exact) return exact;
  throw new SpendingRefused(`No budget line named "${asked}" has spending. The closest: ${closestNames(asked, lines).join(", ")}.`, 404);
}

export interface MerchantsReport {
  from: string; to: string; today: string;
  line: string | null;
  /** Largest first, as spendingView ranks them. Purchases only; refunds stand apart. */
  merchants: { merchant: string; spentCents: number; charges: number; share: string }[];
  /** Negative. Null when nothing came back. */
  refundsCents: number | null;
  purchasesCents: number;
  totalCents: number;
  detail: null | { merchant: string; months: { month: string; spentCents: number }[]; purchasesCents: number; /** Negative: money that came back. spentCents = purchasesCents + refundsCents. */ refundsCents: number; spentCents: number; charges: number };
}
export interface MerchantsInput { rows: ReportRow[]; allNames: string[]; range: DateRange; today: string; line: string | null; merchant: string | null }

const linesOf = (rows: ReportRow[]) => [...new Set(rows.map((r) => r.category))];

/** The rows of the named budget line (any case), and the line's own spelling; all rows when none is named. */
function narrowToLine(rows: ReportRow[], line: string | null): { rows: ReportRow[]; line: string | null } {
  if (line === null) return { rows, line: null };
  const name = resolveLine(line, linesOf(rows));
  return { rows: rows.filter((r) => r.category === name), line: name };
}

export function buildMerchantsReport(input: MerchantsInput): MerchantsReport {
  const { range, today } = input;
  const narrowed = narrowToLine(input.rows, input.line);
  const inRange = entriesIn(narrowed.rows, range) as ReportRow[];
  const view = spendingView(byMerchant(narrowed.rows), range, true);
  const charges = new Map<string, number>();
  for (const r of inRange) if (r.cents > 0) charges.set(r.merchant, (charges.get(r.merchant) ?? 0) + 1);
  let detail: MerchantsReport["detail"] = null;
  if (input.merchant !== null) {
    const name = resolveMerchant(input.merchant, input.allNames);
    const f = merchantFigures(narrowed.rows.filter((r) => r.merchant === name), [], range, today);
    detail = {
      merchant: name,
      months: f.months.map((month) => ({ month, spentCents: f.byMonth[month] ?? 0 })),
      purchasesCents: f.purchasesCents,
      refundsCents: -f.refundsCents,
      spentCents: f.spentCents,
      charges: charges.get(name) ?? 0,
    };
  }
  return {
    from: range.from, to: range.to, today,
    line: narrowed.line,
    merchants: view.lines.map((l) => ({ merchant: l.category, spentCents: l.total, charges: charges.get(l.category) ?? 0, share: shareText(l.total, view.purchasesCents) })),
    refundsCents: view.refunds?.total ?? null,
    purchasesCents: view.purchasesCents,
    totalCents: view.totalCents,
    detail,
  };
}

export interface TransactionsList {
  from: string; to: string; today: string;
  line: string | null; merchant: string | null;
  /** Newest first (date, then id), at most `limit`. amountCents: spent is positive, money back negative. */
  rows: { date: string; merchant: string; amountCents: number; line: string; account: string }[];
  count: number; totalCents: number; limit: number;
  /** Rows in the period (and from the merchant, when one is named) that are not spending. 0 when a budget line is named. */
  leftOut: number;
}
export interface TransactionsInput extends MerchantsInput { prepared: NormalizedTxn[]; nameOf: (t: NormalizedTxn) => string; accounts: Account[]; limit: number }

export function buildTransactionsList(input: TransactionsInput): TransactionsList {
  const { range, today, limit } = input;
  const spendingIds = new Set(input.rows.map((r) => r.id));
  const narrowed = narrowToLine(input.rows, input.line);
  const merchant = input.merchant === null ? null : resolveMerchant(input.merchant, input.allNames);
  const matching = (entriesIn(narrowed.rows, range) as ReportRow[])
    .filter((r) => merchant === null || r.merchant === merchant)
    .sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.date < b.date ? 1 : -1));
  const accountName = (id: string) => input.accounts.find((a) => a.id === id)?.name ?? id;
  const leftOut = input.line !== null ? 0 : input.prepared.filter((t) => {
    const date = t.date.slice(0, 10);
    return date >= range.from && date <= range.to && !spendingIds.has(t.sourceTransactionId) && (merchant === null || input.nameOf(t) === merchant);
  }).length;
  return {
    from: range.from, to: range.to, today,
    line: narrowed.line, merchant,
    rows: matching.slice(0, limit).map((r) => ({ date: r.date, merchant: r.merchant, amountCents: r.cents, line: r.category, account: accountName(r.accountId) })),
    count: matching.length,
    totalCents: matching.reduce((sum, r) => sum + r.cents, 0),
    limit,
    leftOut,
  };
}
