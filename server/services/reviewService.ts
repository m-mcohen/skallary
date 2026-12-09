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
  REVIEW_UNKNOWN, accountNames, reviewFingerprint, reviewRows, selectReviewRows, validateReviewRequest,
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
 * exactly that row. With --rule, the command takes one merchant and makes one filing that writes
 * only its rule: the rule files that merchant's rows, past and future, in every account, and Undo
 * of that one filing deletes the rule and returns all of them. One merchant per command, because
 * two merchants' rules can match each other's rows, and the log holds one rule per filing.
 * --rule never makes a transfer rule: that would turn the merchant's filed purchases into transfers.
 *
 * The writes are made and then checked inside one transaction: every chosen row must land in the
 * category (or as the transfer) asked for, or nothing is kept. The answer also says how many other
 * rows the rule filed. A dry run does the same and is always rolled back.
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
  // A transfer rule flags every row with that payee, including purchases already filed under a
  // category, so it would quietly take them out of spending. skl review never makes one.
  if (request.makeRule && isTransfer) {
    throw new ReviewRefused('A rule from skl review cannot file a merchant as Transfer, because it would also turn that merchant\'s past purchases, already filed, into transfers. File these rows as Transfer without --rule. To make a transfer rule on purpose, use skl file "<merchant>" "Transfer" --all. Nothing was filed.', 400);
  }

  try {
    // Checked and written in one transaction, so a sync cannot land between the check and the writes.
    return repo.inTransaction(() => {
      const accounts = repo.getAccounts();
      const before = getUncategorized();
      const chosen = selectReviewRows(snapshot.rows, accounts, request.numbers, before);
      if (typeof chosen === "string") throw new ReviewRefused(chosen, chosen.startsWith("That review list has no row") ? 400 : 409);
      // The filings: one per row, or with --rule one for the command, holding its one rule.
      const filings: FilingInput[] = [];
      const ids = new Map<number, number>();
      let rule: string | null = null;
      if (request.makeRule) {
        const nameless = chosen.find(({ txn }) => !ruleKeyFor(txn));
        if (nameless) throw new ReviewRefused(`Row ${nameless.row.number} has no merchant name, so it cannot become a rule. File it without --rule. Nothing was filed.`, 400);
        // One rule per command: two merchants' rules could match each other's rows (Example Shop
        // also matches Example Shop Annex), and Undo of one would then leave rows the other filed.
        const merchants = new Map<string, string>();
        for (const { row, txn } of chosen) if (!merchants.has(ruleKeyFor(txn))) merchants.set(ruleKeyFor(txn), row.merchant);
        if (merchants.size > 1) {
          throw new ReviewRefused(`--rule files one merchant at a time, and these rows come from ${merchants.size}: ${[...merchants.values()].join(", ")}. Run skl review file once for each merchant. Nothing was filed.`, 400);
        }
        const { row, txn } = chosen[0];
        const writes = buildFiling({ txn, choice: category, isTransfer, from: "skl review", needsCategory: false, alsoRule: true });
        if (!writes?.rule) throw new ReviewRefused(`Row ${row.number} cannot be filed. Nothing was filed.`, 400);
        rule = ruleKeyFor(txn);
        filings.push({ sourceTransactionId: txn.sourceTransactionId, label: row.merchant, fromCategory: "Uncategorized", toCategory: category, rule: writes.rule, adjustment: null });
      } else {
        for (const { row, txn } of chosen) {
          const writes = buildFiling({ txn, choice: category, isTransfer, from: "skl review", needsCategory: false, alsoRule: false });
          if (!writes) throw new ReviewRefused(`Row ${row.number} cannot be filed. Nothing was filed.`, 400);
          filings.push({ sourceTransactionId: txn.sourceTransactionId, label: row.merchant, fromCategory: "Uncategorized", toCategory: category, rule: null, adjustment: writes.adjustment });
        }
      }
      filings.forEach((filing, k) => {
        const { id } = fileOne(filing);
        if (request.makeRule) for (const { row } of chosen) ids.set(row.number, id);
        else ids.set(chosen[k].row.number, id);
      });

      // Every chosen row must land where it was asked to, or nothing is kept.
      const mapping = repo.getCategoryMappings();
      const after = new Map(prepareTransactions(repo.getTransactions(), { rules: repo.getCategorizationRules(), adjustments: repo.getTransactionAdjustments(), accounts, mapping })
        .map((t) => [t.sourceTransactionId, t]));
      for (const { row, txn } of chosen) {
        const landed = after.get(txn.sourceTransactionId);
        const where = !landed ? "left out of the app"
          : landed.isTransfer ? (isTransfer ? null : "as a transfer")
          : isTransfer ? (landed.sourceCategory ? `under ${mapping[landed.sourceCategory] ?? landed.sourceCategory}` : "with no category")
          : !landed.sourceCategory ? "with no category"
          : (mapping[landed.sourceCategory] ?? landed.sourceCategory) === category ? null
          : `under ${mapping[landed.sourceCategory] ?? landed.sourceCategory}`;
        if (where === null) continue;
        const why = where === "with no category" && request.makeRule
          ? "a rule on its merchant name would not match it, so file it without --rule"
          : "an earlier correction on Transactions decides it";
        throw new ReviewRefused(`Row ${row.number} would end up ${where}, not ${isTransfer ? "a transfer" : category}; ${why}. Nothing was filed.`, 400);
      }

      // Rows the rule filed beyond the chosen ones, said so nothing happens unseen.
      const chosenIds = new Set(chosen.map(({ txn }) => txn.sourceTransactionId));
      const still = new Set(getUncategorized().map((t) => t.sourceTransactionId));
      const others = before.filter((t) => !chosenIds.has(t.sourceTransactionId) && !still.has(t.sourceTransactionId))
        .sort((a, b) => a.date.localeCompare(b.date));
      const accountShown = accountNames(accounts);
      const alsoFiled = {
        count: others.length,
        accounts: [...new Set(others.map((t) => accountShown(t.accountId)))],
        firstDate: others[0]?.date ?? null,
        lastDate: others[others.length - 1]?.date ?? null,
      };

      const result: ReviewFiled = {
        dryRun: request.dryRun,
        category,
        rows: chosen.map(({ row }) => ({ ...row, filingId: request.dryRun ? null : ids.get(row.number)! })),
        rules: rule ? [rule] : [],
        alsoFiled,
      };
      if (request.dryRun) throw new DryRunDone(result);
      return result;
    });
  } catch (e) {
    if (e instanceof DryRunDone) return e.result;
    throw e;
  }
}
