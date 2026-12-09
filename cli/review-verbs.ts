// cli/review-verbs.ts -- skl review: the transactions with no category, numbered, and filing them
// by number. Kept apart from app-verbs.ts, which hands this file its own helpers, so the two files
// do not import each other. The numbering lives in the app (GET /api/review), under a batch word
// that skl review file must name, so a number can never pick a row from a different list.
import type { AppContext } from "./app-verbs.js";
import { Refused } from "./sample-mode.js";
import { DRY_RUN_NOTE, type VerbTools } from "./layout-verbs.js";
import { formatCents } from "../src/domain/money.js";
import { formatMonthShort } from "../src/domain/period.js";
import { parseReviewNumbers, type ReviewFiled, type ReviewList, type ReviewRow } from "../src/domain/review.js";

export const REVIEW_USAGE = `Review
skl review
skl review file <numbers> "<category>" --batch <batch> [--rule]
Lists transactions with no category, numbered, with a likely category where history is clear.
File by number, one such as 3 or several such as 1,3,4, with the batch word the list printed.
--rule also files past and future charges from that merchant, in every account.
--rule takes one merchant at a time; skl file --all names a merchant instead of a number.`;

/** The review command's own options, besides --json, --port, --db and --dry-run. */
const OWN_OPTIONS = ["--batch", "--rule"];

/** skl review's words, checked before anything is sent anywhere. */
export function reviewArgsOrRefuse(argv: string[]): void {
  // It reads the open app; --db names a file, which only the "(file)" commands read.
  if (argv.includes("--db")) throw new Refused("skl review reads the open app, not a database file. Start the app and run it without --db.");
  for (const word of argv) {
    if (!word.startsWith("--")) continue;
    const name = word.split("=")[0];
    if (![...OWN_OPTIONS, "--json", "--port", "--dry-run"].includes(name)) throw new Refused(`skl review has no option ${name}. Its options: --batch, --rule.`);
    if (word.includes("=")) throw new Refused(`Write ${name} ${word.slice(name.length + 1)}, with a space, not ${word}.`);
  }
}

const rowWords = (r: ReviewRow) => `${r.number}. ${r.date} ${r.merchant}, ${formatCents(r.amountCents)}, ${r.account}`;

export async function runReviewVerb(argv: string[], ctx: AppContext, tools: VerbTools): Promise<void> {
  reviewArgsOrRefuse(argv);
  const [, sub, numbersWord, category, ...extra] = tools.positional(argv);
  if (sub === undefined) {
    if (argv.includes("--batch") || argv.includes("--rule")) throw new Refused('--batch and --rule go with skl review file <numbers> "<category>".');
    const list = await tools.call<ReviewList>(ctx, "GET", "/review");
    if (argv.includes("--json")) return tools.json(ctx, list);
    if (list.rows.length === 0) {
      ctx.out("Nothing to review: every transaction has a category.");
      return;
    }
    ctx.out(`${list.rows.length} ${list.rows.length === 1 ? "transaction has" : "transactions have"} no category, newest first. Batch: ${list.batch}`);
    ctx.out("");
    const merchantWidth = Math.max(24, ...list.rows.map((r) => r.merchant.length + 2));
    const accountWidth = Math.max(10, ...list.rows.map((r) => r.account.length + 2));
    const numberWidth = String(list.rows.length).length + 2;
    const line = (n: string, date: string, merchant: string, amount: string, account: string, likely: string) =>
      `${n.padEnd(numberWidth)}${date.padEnd(12)}${merchant.padEnd(merchantWidth)}${amount.padStart(12)}  ${account.padEnd(accountWidth)}${likely}`.trimEnd();
    ctx.out(line("#", "Date", "Merchant", "Amount", "Account", "Likely category"));
    for (const r of list.rows) ctx.out(line(String(r.number), r.date, r.merchant, formatCents(r.amountCents), r.account, r.likelyCategory ?? ""));
    ctx.out("");
    ctx.out(`To file: skl review file <numbers> "<category>" --batch ${list.batch}`);
    ctx.out("Add --rule to file one merchant's charges, past and future, in every account. A likely category is only a suggestion; nothing is filed until you file it.");
    ctx.out("These numbers belong to this list only and last 30 minutes. Run skl review again for a fresh list.");
    return;
  }
  if (sub !== "file") throw new Refused(`Use skl review to list, or skl review file <numbers> "<category>" --batch <batch> to file.`);
  if (!numbersWord || !category?.trim()) throw new Refused('Give the row numbers and the category, such as skl review file 1,3 "Dining" --batch <batch>.');
  if (extra.length) throw new Refused(`Put the category in quotes if it has spaces. Drop "${extra.join(" ")}".`);
  const numbers = parseReviewNumbers(numbersWord);
  if (typeof numbers === "string") throw new Refused(numbers);
  const batch = tools.flag(argv, "--batch");
  if (!batch?.trim() || batch.startsWith("--")) throw new Refused("Add --batch with the batch word skl review printed. Run skl review first if you have not.");
  const body = { batch: batch.trim(), numbers, category: category.trim(), makeRule: argv.includes("--rule"), dryRun: ctx.dryRun };
  // A dry run is still sent: the app checks the rows and the category, and writes nothing.
  const send = (ctx: AppContext) => tools.call<ReviewFiled>(ctx, "POST", "/review/file", body);
  const r = await send({ ...ctx, dryRun: false });
  if (argv.includes("--json")) return tools.json(ctx, r);
  const count = `${r.rows.length} ${r.rows.length === 1 ? "transaction" : "transactions"}`;
  if (r.dryRun) {
    ctx.out(DRY_RUN_NOTE);
    ctx.out(`Without --dry-run, the result would be: ${count} filed as ${r.category}.`);
  } else {
    ctx.out(`Filed ${count} as ${r.category}:`);
  }
  for (const row of r.rows) ctx.out(rowWords(row));
  for (const key of r.rules) {
    ctx.out(`${r.dryRun ? "A rule would be added" : "Rule added"}: charges from "${key}", past and future, in every account, file as ${r.category}.`);
    const also = r.alsoFiled;
    if (also.count) {
      const months = [also.firstDate, also.lastDate].map((d) => formatMonthShort(String(d).slice(0, 7)));
      const span = months[0] === months[1] ? months[0] : `${months[0]} to ${months[1]}`;
      ctx.out(`The rule ${r.dryRun ? "would also file" : "also filed"} ${also.count} other ${also.count === 1 ? "charge" : "charges"} matching "${key}" (${also.accounts.join(", ")}; ${span}).`);
    }
  }
  if (!r.dryRun) ctx.out(r.rules.length
    ? "Undo: the rule is one filing under Recent categorizations on the Transactions screen; undoing it returns every row it filed to no category."
    : "Undo: each filing is listed under Recent categorizations on the Transactions screen.");
}
