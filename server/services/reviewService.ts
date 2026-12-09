// server/services/reviewService.ts
//
// skl review: GET /api/review lists the transactions with no category, numbered, and keeps
// that numbering as a snapshot under an opaque batch word. POST /api/review/file files rows of
// one snapshot by number.
//
// Snapshots live in this process only: at most 100, each for 30 minutes. A batch that is
// unknown, expired, pushed out by newer lists, or from before a restart is refused; its
// numbering is never rebuilt from the current queue, because the queue may have moved.
//
// Filing several rows is one database transaction. Every chosen row is checked against the
// app as it is now inside that transaction, before anything is written, and each row is then
// filed with the same single-row filing step the screens use (categorizationService), so the
// rule, the one-row change, the log entry and Undo behave exactly as they do on Transactions.
import { randomBytes } from "node:crypto";
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import { getUncategorized } from "./connectorService.js";
import { fileCategorization } from "./categorizationService.js";
import { prepareTransactions } from "../../src/domain/pipeline.js";
import { buildFiling, type FilingInput } from "../../src/domain/categorizations.js";
import { ruleKeyFor } from "../../src/domain/rules.js";
import {
  REVIEW_UNKNOWN, reviewFingerprint, reviewRows, selectReviewRows, validateReviewRequest,
  type ReviewFiled, type ReviewList, type ReviewSnapshotRow,
} from "../../src/domain/review.js";

/** A refusal with its HTTP status: 400 for a request that cannot be right, 409 for a list that no longer holds. */
export class ReviewRefused extends Error {
  constructor(message: string, readonly status: 400 | 409) {
    super(message);
  }
}

export const MAX_REVIEW_LISTS = 100;
export const REVIEW_LIST_MS = 30 * 60 * 1000;
const TRANSFER_LABEL = "Transfer (not spending)";

interface Snapshot { madeAt: number; rows: ReviewSnapshotRow[] }
/** Oldest first (a Map keeps insertion order). */
const lists = new Map<string, Snapshot>();

/** What a restart does to the kept lists. For tests. */
export function forgetReviewLists(): void {
  lists.clear();
}

function prune(now: number): void {
  for (const [batch, s] of lists) if (now - s.madeAt >= REVIEW_LIST_MS) lists.delete(batch);
  while (lists.size > MAX_REVIEW_LISTS) lists.delete(lists.keys().next().value!);
}

/** The review list as it is now, kept under a new batch word. */
export function listReview(now: () => number = Date.now): ReviewList {
  const repo = sqliteFinanceRepository();
  const mapping = repo.getCategoryMappings();
  const accounts = repo.getAccounts();
  const uncategorized = getUncategorized();
  const history = prepareTransactions(repo.getTransactions(), { rules: repo.getCategorizationRules(), adjustments: repo.getTransactionAdjustments(), accounts, mapping });
  const rows = reviewRows(uncategorized, history, mapping, accounts);
  const byId = new Map(uncategorized.map((t) => [t.sourceTransactionId, t]));
  let batch: string;
  do batch = randomBytes(5).toString("hex"); while (lists.has(batch));
  lists.set(batch, { madeAt: now(), rows: rows.map((row) => ({ row, fingerprint: reviewFingerprint(byId.get(row.sourceTransactionId)!, row.account) })) });
  prune(now());
  return { batch, rows };
}

/** The category as the app spells it, or the refusal for a name it does not know. */
function knownCategory(word: string, mapping: Record<string, string>): string {
  if (word.toLowerCase() === "transfer" || word.toLowerCase() === TRANSFER_LABEL.toLowerCase()) return TRANSFER_LABEL;
  const names = [...new Set(Object.values(mapping))].filter(Boolean);
  const found = names.find((n) => n.toLowerCase() === word.toLowerCase());
  if (!found) throw new ReviewRefused(`There is no category named "${word}". Use a name the category picker on Transactions shows, or Transfer. Nothing was filed.`, 400);
  return found;
}

export interface ReviewFileDeps {
  now?: () => number;
  /** The single-row filing step. Tests pass one that fails part way, to see the whole filing roll back. */
  fileOne?: (filing: FilingInput) => { id: number };
}

/** Carries a dry run's answer out of its transaction, which is then rolled back. */
class DryRunDone extends Error {
  constructor(readonly result: ReviewFiled) {
    super("dry run");
  }
}

/**
 * Files the chosen rows of one kept list, all or none.
 *
 * Without --rule, each row gets its own one-row change and its own log entry, so each Undo returns
 * exactly that row. With --rule, each merchant gets one filing that writes only its rule: the rule
 * files that merchant's rows, and Undo of that one filing deletes the rule and returns all of them
 * (the rows of one merchant share its filing id). A one-row change beside the rule would make a
 * row's Undo dishonest, since the rule would keep the row filed.
 *
 * The writes are made and then checked inside one transaction: every chosen row must have its
 * category afterwards, or nothing is kept. A dry run does the same and is always rolled back.
 */
export function fileReview(input: unknown, deps: ReviewFileDeps = {}): ReviewFiled {
  const now = deps.now ?? Date.now;
  const fileOne = deps.fileOne ?? ((f: FilingInput) => fileCategorization(f));
  const request = validateReviewRequest(input);
  if (typeof request === "string") throw new ReviewRefused(request, 400);
  prune(now());
  const snapshot = lists.get(request.batch);
  if (!snapshot) throw new ReviewRefused(REVIEW_UNKNOWN, 409);
  const repo = sqliteFinanceRepository();
  const category = knownCategory(request.category, repo.getCategoryMappings());
  const isTransfer = category === TRANSFER_LABEL;

  try {
    // Checked and written in one transaction, so a sync cannot land between the check and the writes.
    return repo.inTransaction(() => {
      const chosen = selectReviewRows(snapshot.rows, repo.getAccounts(), request.numbers, getUncategorized());
      if (typeof chosen === "string") throw new ReviewRefused(chosen, chosen.startsWith("That review list has no row") ? 400 : 409);
      // The filings: one per row, or with --rule one per merchant (in the order first chosen).
      const groups = new Map<string, { filing: FilingInput; numbers: number[] }>();
      for (const { row, txn } of chosen) {
        const key = request.makeRule ? ruleKeyFor(txn) : txn.sourceTransactionId;
        if (request.makeRule && !key) throw new ReviewRefused(`Row ${row.number} has no merchant name, so it cannot become a rule. File it without --rule. Nothing was filed.`, 400);
        const group = groups.get(key);
        if (group) { group.numbers.push(row.number); continue; }
        const writes = buildFiling({ txn, choice: category, isTransfer, from: "skl review", needsCategory: false, alsoRule: request.makeRule });
        if (!writes) throw new ReviewRefused(`Row ${row.number} cannot be filed. Nothing was filed.`, 400);
        const filing: FilingInput = request.makeRule
          ? { sourceTransactionId: txn.sourceTransactionId, label: row.merchant, fromCategory: "Uncategorized", toCategory: category, rule: writes.rule, adjustment: null }
          : { sourceTransactionId: txn.sourceTransactionId, label: row.merchant, fromCategory: "Uncategorized", toCategory: category, rule: null, adjustment: writes.adjustment };
        groups.set(key, { filing, numbers: [row.number] });
      }
      const ids = new Map<number, number>();
      for (const { filing, numbers } of groups.values()) {
        const { id } = fileOne(filing);
        for (const n of numbers) ids.set(n, id);
      }
      // Every chosen row must now have a category. A merchant rule matches the payee, so a row
      // whose name came from elsewhere would stay unfiled: refuse rather than report it filed.
      const still = new Set(getUncategorized().map((t) => t.sourceTransactionId));
      const missed = chosen.find(({ txn }) => still.has(txn.sourceTransactionId));
      if (missed) throw new ReviewRefused(`A rule on its merchant name would not file row ${missed.row.number}, so --rule cannot file it. File it without --rule. Nothing was filed.`, 400);
      const result: ReviewFiled = {
        dryRun: request.dryRun,
        category,
        rows: chosen.map(({ row }) => ({ ...row, filingId: request.dryRun ? null : ids.get(row.number)! })),
        rules: request.makeRule ? [...groups.keys()] : [],
      };
      if (request.dryRun) throw new DryRunDone(result);
      return result;
    });
  } catch (e) {
    if (e instanceof DryRunDone) return e.result;
    throw e;
  }
}
