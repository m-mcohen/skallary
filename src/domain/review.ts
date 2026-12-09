// src/domain/review.ts
//
// skl review: the transactions with no category, numbered so a person (or Claude) can file
// them by number. Pure: the server keeps each numbered list as a snapshot and checks it here.
//
// A number is only a short name for one row of one list. Each number is bound to the row's
// transaction id and to what was shown for it (date, account, amount, merchant), so a bank
// sync that adds, changes or removes rows after the list was printed can never make a number
// select a different transaction: a changed or missing row refuses the whole filing.
import { ruleKeyFor } from "./rules";
import { displayAccountName } from "./account-display";
import type { Account, NormalizedTxn } from "./types";

/** One numbered row of a review list. */
export interface ReviewRow {
  number: number;
  sourceTransactionId: string;
  date: string;
  merchant: string;
  amountCents: number;
  account: string;
  /** A category the history suggests, or null when there is none or it is not clear. Never filed on its own. */
  likelyCategory: string | null;
}

/** GET /api/review: the rows, and the batch word that names this list for skl review file. */
export interface ReviewList {
  batch: string;
  rows: ReviewRow[];
}

/** POST /api/review/file. */
export interface ReviewFileRequest {
  batch: string;
  numbers: number[];
  category: string;
  makeRule: boolean;
  dryRun: boolean;
}

/** What a review filing did, or with dryRun what it would do. */
export interface ReviewFiled {
  dryRun: boolean;
  category: string;
  rows: (ReviewRow & { filingId: number | null })[];
  /** The merchant key a rule was (or would be) added for: none, or one (--rule takes one merchant). */
  rules: string[];
  /** Rows the rule filed (or would file) beyond the chosen ones, past and present, in any account. */
  alsoFiled: { count: number; accounts: string[]; firstDate: string | null; lastDate: string | null };
}

/** The words for a list that no longer matches the app. */
export const REVIEW_CHANGED = "That review list has changed. Run skl review again; nothing was filed.";
/** The words for a batch the app does not keep (unknown, expired, or from before a restart). */
export const REVIEW_UNKNOWN = "That review list is not kept any more: lists last 30 minutes and end when the app restarts. Run skl review again; nothing was filed.";

/** The merchant as a review row shows it. */
export function reviewMerchant(t: NormalizedTxn): string {
  return (t.payee ?? t.merchant ?? t.description ?? "").trim() || "(no name)";
}

/**
 * What was shown for a row, and everything the bank can change about it: the account's name as
 * shown, and the row's date, account, amount, names, memo, pending flag and the bank's own update
 * time. Any change to these after the list was made refuses the filing.
 */
export function reviewFingerprint(t: NormalizedTxn, accountShown: string): string {
  return JSON.stringify([t.date, t.accountId, accountShown, t.amountCents, t.payee ?? null, t.merchant ?? null, t.description ?? null,
    t.memo ?? null, t.pending ?? false, t.sourceUpdatedAt ?? null]);
}

/** The account's name as a review row shows it. */
export function accountNames(accounts: Account[]): (id: string) => string {
  const names = new Map(accounts.map((a) => [a.id, displayAccountName(a.name)]));
  return (id) => names.get(id) ?? id;
}

/**
 * The category the household's history files this merchant under, or null. History is the
 * prepared rows (rules and corrections applied) under the same normalized merchant key that
 * rules match on (ruleKeyFor, as skl file --all uses). Only one clear answer is a suggestion:
 * a merchant filed under two or more categories gives none.
 */
export function likelyCategory(t: NormalizedTxn, history: NormalizedTxn[], mapping: Record<string, string>): string | null {
  const key = ruleKeyFor(t);
  if (!key) return null;
  const seen = new Set<string>();
  for (const h of history) {
    if (h.sourceTransactionId === t.sourceTransactionId || !h.sourceCategory || h.isTransfer) continue;
    if (ruleKeyFor(h) !== key) continue;
    seen.add(mapping[h.sourceCategory] ?? h.sourceCategory);
  }
  return seen.size === 1 ? [...seen][0] : null;
}

/** The numbered rows: newest date first, then transaction id, numbered from 1. */
export function reviewRows(uncategorized: NormalizedTxn[], history: NormalizedTxn[], mapping: Record<string, string>, accounts: Account[]): ReviewRow[] {
  const accountShown = accountNames(accounts);
  return [...uncategorized]
    .sort((a, b) => b.date.localeCompare(a.date) || a.sourceTransactionId.localeCompare(b.sourceTransactionId))
    .map((t, i) => ({
      number: i + 1,
      sourceTransactionId: t.sourceTransactionId,
      date: t.date,
      merchant: reviewMerchant(t),
      amountCents: t.amountCents,
      account: accountShown(t.accountId),
      likelyCategory: likelyCategory(t, history, mapping),
    }));
}

/** "3" or "1,3,4" as numbers, or the plain-words reason they are refused. */
export function parseReviewNumbers(word: string): number[] | string {
  const parts = word.split(",").map((p) => p.trim());
  const bad = 'Give the row numbers from skl review, one such as 3 or several such as 1,3,4.';
  if (parts.length === 0 || parts.some((p) => !/^\d+$/.test(p))) return bad;
  const numbers = parts.map(Number);
  if (numbers.some((n) => !Number.isSafeInteger(n) || n < 1)) return bad;
  const repeated = numbers.find((n, i) => numbers.indexOf(n) !== i);
  if (repeated !== undefined) return `Row ${repeated} is named twice. Name each row once.`;
  return numbers;
}

/** A checked POST /api/review/file body, or the plain-words reason it is refused. */
export function validateReviewRequest(input: unknown): ReviewFileRequest | string {
  if (!input || typeof input !== "object") return "Send the batch, the row numbers and the category.";
  const raw = input as Record<string, unknown>;
  const batch = typeof raw.batch === "string" ? raw.batch.trim() : "";
  if (!batch) return "Give the batch word that skl review printed.";
  if (!Array.isArray(raw.numbers) || raw.numbers.length === 0 || raw.numbers.some((n) => typeof n !== "number")) return "Give the row numbers from skl review, one such as 3 or several such as 1,3,4.";
  const numbers = parseReviewNumbers(raw.numbers.join(","));
  if (typeof numbers === "string") return numbers;
  const category = typeof raw.category === "string" ? raw.category.trim() : "";
  if (!category) return "Give the category to file the rows under.";
  if (raw.makeRule !== undefined && typeof raw.makeRule !== "boolean") return "makeRule must be true or false.";
  if (raw.dryRun !== undefined && typeof raw.dryRun !== "boolean") return "dryRun must be true or false.";
  return { batch, numbers, category, makeRule: raw.makeRule === true, dryRun: raw.dryRun === true };
}

/** A snapshot row: the number, the transaction it names, and what was shown for it. */
export interface ReviewSnapshotRow {
  row: ReviewRow;
  fingerprint: string;
}

/**
 * The transactions the chosen numbers name, checked against the app as it is now. Refuses a
 * number the list does not have, and refuses the whole selection (REVIEW_CHANGED) when any
 * chosen row is gone, has a category, or shows something other than what was printed.
 */
export function selectReviewRows(snapshot: ReviewSnapshotRow[], accountsNow: Account[], numbers: number[], uncategorizedNow: NormalizedTxn[]): { row: ReviewRow; txn: NormalizedTxn }[] | string {
  const accountShown = accountNames(accountsNow);
  const byNumber = new Map(snapshot.map((s) => [s.row.number, s]));
  const missing = numbers.find((n) => !byNumber.has(n));
  if (missing !== undefined) return `That review list has no row ${missing}; it has ${snapshot.length === 1 ? "1 row" : `rows 1 to ${snapshot.length}`}. Nothing was filed.`;
  const now = new Map(uncategorizedNow.map((t) => [t.sourceTransactionId, t]));
  const out: { row: ReviewRow; txn: NormalizedTxn }[] = [];
  for (const n of numbers) {
    const s = byNumber.get(n)!;
    const txn = now.get(s.row.sourceTransactionId);
    if (!txn || reviewFingerprint(txn, accountShown(txn.accountId)) !== s.fingerprint) return REVIEW_CHANGED;
    out.push({ row: s.row, txn });
  }
  return out;
}
