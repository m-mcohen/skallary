// cli/app-verbs.ts -- the verbs that talk to the RUNNING app. Each one makes the same call a screen makes, against
// http://127.0.0.1:4321 (or --port), so nothing touches the database directly and nothing needs a
// build or a restart. The older verbs in finance.ts write the database file itself and stay as
// they were. Every verb says in plain words what it changed; a refusal prints the server's own
// words and exits 1; --dry-run prints the call without sending it.
import { parseDollarsToCents, formatCents } from "../src/domain/money.js";
import { displayAccountName } from "../src/domain/account-display.js";
import { ruleKeyFor } from "../src/domain/rules.js";
import { CADENCE_LABELS } from "../src/domain/recurring-choices.js";
import { planForMonth } from "../src/domain/plan-choice.js";
import { HAND_PRIORITY } from "../src/domain/categorizations.js";
import { usualMonthLines } from "../src/domain/budget.js";
import { addMonths } from "../src/domain/scenario.js";
import { ONE_TIME_LINE, whatIfProblem, type WhatIf, type WhatIfChange } from "../src/domain/what-if.js";
import type { Account, NormalizedTxn } from "../src/domain/types.js";
import type { Plan, BudgetLine, WishlistItem } from "../src/domain/plan-types.js";
import type { Cadence } from "../src/domain/recurring.js";
import { assertSampleServer, Refused } from "./sample-mode.js";
import { SETUP_STEPS } from "../src/domain/setup-progress.js";
import { formatPeriodLabel } from "../src/domain/period.js";
import type { SpendingReport } from "../src/domain/spending-report.js";

export const APP_USAGE = `Running-app commands use the open app. Add --dry-run to preview a change.
File commands work with the app closed. Add --json for structured results.
Outside the sample window: --port <n> selects an app; --db <path> selects a file.

Accounts
skl accounts
skl account list|include|exclude [<accountId>]                  (file)
skl file "<merchant>" "<category>" [--all]

Budget
skl spending ["<line>"] [--year YYYY] [--plan "<name>"]
How each spending line did this year so far: spent, budget, difference, last year.
--plan picks the budget year when two start in the same year.
skl budget change "<line>" <dollars> [--from YYYY-MM]
skl budget set <planId> <category> <dollars> [--period YYYY-MM]  (file)
skl plan create <id> <name> <start YYYY-MM-DD> <end YYYY-MM-DD>  (file)
skl plan list                                               (file)
skl pot floor <dollars>
skl pot account "<account name part>"

Recurring charges
skl recurring list
skl recurring mark "<merchant>" <dollars|all> <cadence> [--account "<name part>"]
skl recurring unmark|hide "<merchant>" [<dollars>] [--account "<name part>"]
Cadence: monthly, weekly, biweekly, quarterly, annual. Optional: --label "<text>".

Goals
skl goal add <id> <name> <dollars> [YYYY-MM-DD]                 (file)
Optional: --type <template>, --planned <dollars>, --priority N, --current <dollars>, --notes <text>.
skl goal list                                               (file)
skl goal link <goalId> <accountId> entire|fixed [<dollars>]    (file)
skl goal unlink <goalId> <accountId>                          (file)

Wish list
skl wishlist add "<name>" <dollars> [--priority N]
skl wishlist add <id> <name> <dollars> [--priority N]          (file)
skl wishlist list                                           (file)

What-ifs
skl what-if add "<name>" --raise|--set|--new "<line>" <dollars>
skl what-if add "<name>" --once "<label>" <dollars> [--month YYYY-MM]
skl what-if list
Raise adds to the usual monthly amount. Set replaces it; zero cuts it. New adds a cost.

Forecast and runway
skl actuals rollup                                          (file)
skl forecast <planId>                                       (file)
skl runway <planId>                                         (file)

Bank
skl sync`;

const CADENCES = Object.keys(CADENCE_LABELS) as Cadence[];


function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** The positional words, with every --flag and its value taken out. */
function positional(argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      if (!["--dry-run", "--json", "--all"].includes(argv[i])) i++;
      continue;
    }
    out.push(argv[i]);
  }
  return out;
}

export interface AppContext {
  base: string;
  sample?: boolean;
  dryRun: boolean;
  out: (line: string) => void;
}

/** What a verb says once its write is done; in a dry run, what it would have said. */
function done(ctx: AppContext, text: string): void {
  ctx.out(ctx.dryRun ? `Nothing sent (dry run). It would say: ${text}` : text);
}

async function call<T>(ctx: AppContext, method: string, path: string, body?: unknown): Promise<T> {
  if (ctx.dryRun && method !== "GET") {
    ctx.out(`Would send ${method} ${path}${body === undefined ? "" : " " + JSON.stringify(body)}`);
    return undefined as T;
  }
  let res: Response;
  try {
    res = await fetch(ctx.base + "/api" + path, {
      method,
      // No Origin header: the server's guard then checks Host, which is loopback here, while an
      // Origin naming another port is refused. Connection: close, so the process ends at once.
      headers: { "Content-Type": "application/json", Connection: "close" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Refused(`The app is not running at ${ctx.base}. Start it with run.bat, then try again.`);
  }
  if (!res.ok) {
    let words = `${method} ${path} failed (${res.status}).`;
    try {
      const j = (await res.json()) as { error?: string };
      if (j.error) words = j.error;
    } catch {
      // Not JSON: keep the status line.
    }
    throw new Refused(words);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const dollars = (word: string): number => {
  try {
    const cents = parseDollarsToCents(word);
    if (cents <= 0) throw new Error("not positive");
    return cents;
  } catch {
    throw new Refused(`"${word}" is not an amount in dollars, such as 30.`);
  }
};

/** The charges from a merchant as the app shows it, newest first, and the accounts they sit on. */
async function merchantRows(ctx: AppContext, merchant: string): Promise<{ key: string; rows: NormalizedTxn[] }> {
  const txns = await call<NormalizedTxn[]>(ctx, "GET", "/transactions");
  const wanted = merchant.trim().toLowerCase();
  let rows = txns.filter((t) => ruleKeyFor(t) === wanted);
  if (rows.length === 0) rows = txns.filter((t) => ((t.payee ?? t.merchant ?? "") as string).toLowerCase().includes(wanted));
  if (rows.length === 0) throw new Refused(`No charge from "${merchant}" in the app. Use the merchant's name as Transactions shows it.`);
  rows.sort((a, b) => b.date.localeCompare(a.date));
  return { key: ruleKeyFor(rows[0]), rows };
}

async function accountsByName(ctx: AppContext, part: string | undefined, among: Set<string> | null): Promise<Account> {
  const accounts = await call<Account[]>(ctx, "GET", "/accounts/manage");
  let pool = accounts.filter((a) => !a.archived && (!among || among.has(a.id)));
  if (part) {
    const p = part.toLowerCase();
    pool = pool.filter((a) => a.name.toLowerCase().includes(p) || displayAccountName(a.name).toLowerCase().includes(p));
  }
  if (pool.length === 1) return pool[0];
  if (pool.length === 0) throw new Refused(part ? `No account named like "${part}".` : "No account found.");
  throw new Refused(`Several accounts fit${part ? ` "${part}"` : ""}: ${pool.map((a) => displayAccountName(a.name)).join(", ")}. Add --account "<name part>" to pick one.`);
}

function cadenceOf(word: string | undefined): Cadence {
  const w = (word ?? "").toLowerCase().replace(/^every\s+/, "");
  const byWord: Record<string, Cadence> = { week: "weekly", weekly: "weekly", "2weeks": "biweekly", biweekly: "biweekly", month: "monthly", monthly: "monthly", quarter: "quarterly", quarterly: "quarterly", year: "annual", annual: "annual", yearly: "annual" };
  const c = byWord[w.replace(/\s/g, "")];
  if (!c) throw new Refused(`How often? One of: ${CADENCES.join(", ")}.`);
  return c;
}

async function currentPlan(ctx: AppContext, today: string): Promise<Plan> {
  const plans = await call<Plan[]>(ctx, "GET", "/plans");
  const plan = planForMonth(plans, today.slice(0, 7));
  if (!plan) {
    // While the setup interview is under way (a step answered or skipped, not finished), its last
    // step is where the budget year is made.
    const progress = await call<Record<string, unknown>>(ctx, "GET", "/settings/setup-progress").catch(() => null);
    const started = !!progress && SETUP_STEPS.some((step) => progress[step] !== undefined);
    if (started && !progress?.finishedAt) {
      throw new Refused("No budget year in the app yet. In the setup interview, go to its last step, Your first budget, and choose Make this year's budget.");
    }
    throw new Refused("No budget year in the app yet. Open Budget and choose Set up budget first.");
  }
  return plan;
}

function freeId(name: string, taken: string[]): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
  let id = slug;
  for (let suffix = 2; taken.includes(id); suffix++) id = `${slug}-${suffix}`;
  return id;
}

function changeWords(c: WhatIfChange): string {
  return `${c.label}: ${formatCents(c.amountCents)}${c.kind === "one-time" ? ` once in ${c.fromPeriod}` : " a month"}`;
}

async function whatIfVerb(argv: string[], ctx: AppContext, today: string): Promise<void> {
  const [, sub, name] = argv;
  if (sub !== "add" && sub !== "list") throw new Refused("Use skl what-if add or skl what-if list.");
  const plan = await currentPlan(ctx, today);
  const root = `/plans/${encodeURIComponent(plan.id)}`;
  const scenarios = await call<{ id: string; name: string }[]>(ctx, "GET", root + "/scenarios");
  if (sub === "list") {
    const all = await call<WhatIf[]>(ctx, "GET", root + "/what-ifs");
    if (!all.length) ctx.out("No what-ifs yet. Add one with skl what-if add.");
    for (const w of all) ctx.out(`${scenarios.find((s) => s.id === w.scenarioId)?.name ?? w.scenarioId}: ${w.changes.map(changeWords).join("; ") || "no changes"}`);
    return;
  }
  if (!name?.trim() || name.startsWith("--")) throw new Refused("Give the what-if a name.");
  const choices = argv.filter((a) => ["--raise", "--set", "--new", "--once"].includes(a));
  if (choices.length !== 1) throw new Refused("Choose exactly one of --raise, --set, --new or --once.");
  const choice = choices[0];
  const index = argv.indexOf(choice);
  const [label, amountWord] = argv.slice(index + 1, index + 3);
  if (!label?.trim() || label.startsWith("--") || amountWord === undefined) throw new Refused("Give the change a name and an amount in dollars.");
  // Only the name, one change and the supported options are accepted; dates never silently alter a recurring cost.
  const consumed = new Set([0, 1, 2, index, index + 1, index + 2]);
  for (let i = 3; i < argv.length; i++) {
    if (consumed.has(i)) continue;
    if (argv[i] === "--dry-run" || argv[i] === "--json") continue;
    if (argv[i] === "--month" || argv[i] === "--port") { i++; continue; }
    throw new Refused(`Unknown option or extra word: ${argv[i]}. Run skl help for the command list.`);
  }
  const month = flag(argv, "--month");
  if (argv.includes("--month") && (choice !== "--once" || !month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) throw new Refused("Use --month YYYY-MM only with --once, with a month from 01 to 12.");
  let amountCents: number;
  try {
    amountCents = parseDollarsToCents(amountWord);
    if (!Number.isSafeInteger(amountCents) || amountCents < 0) throw new Error();
  } catch { throw new Refused(`"${amountWord}" is not an amount in dollars, such as 30.`); }
  const nextMonth = addMonths(today.slice(0, 7), 1);
  let category = label.trim();
  if (choice === "--raise" || choice === "--set") {
    const lines = usualMonthLines(await call<BudgetLine[]>(ctx, "GET", root + "/budget-lines"), nextMonth);
    const line = lines.find((l) => l.planningCategory.toLowerCase() === category.toLowerCase());
    if (!line) throw new Refused(`No budget line named "${category}". Use the name shown on Budget.`);
    category = line.planningCategory;
    if (choice === "--raise") amountCents += line.amountCents;
  }
  if (choice === "--new") {
    // A new cost named like an existing line would become a second copy of it.
    const lines = await call<BudgetLine[]>(ctx, "GET", root + "/budget-lines");
    const same = lines.find((l) => l.planningCategory.toLowerCase() === category.toLowerCase());
    if (same) throw new Refused(`"${same.planningCategory}" is already a budget line. To add to it, use --raise "${same.planningCategory}" ${amountWord}.`);
  }
  // Scenario ids are shared by every budget year, including older ones.
  const plans = await call<Plan[]>(ctx, "GET", "/plans");
  const otherScenarios = await Promise.all(plans.filter((p) => p.id !== plan.id).map((p) => call<{ id: string }[]>(ctx, "GET", `/plans/${encodeURIComponent(p.id)}/scenarios`)));
  const id = freeId(name, [...scenarios, ...otherScenarios.flat()].map((s) => s.id));
  // Changes have database-wide ids, so include the unique what-if id.
  const change: WhatIfChange = { id: `${id}-change`, position: 0, kind: choice === "--once" ? "one-time" : choice === "--new" ? "add" : "change", label: label.trim(), planningCategory: choice === "--once" ? ONE_TIME_LINE : category, amountCents, fromPeriod: month ?? nextMonth, untilPeriod: null, loan: null };
  const w: WhatIf = { scenarioId: id, salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [change], rows: [{ kind: "change", refId: change.id, position: 0, on: true }] };
  const problem = whatIfProblem(w);
  if (problem) throw new Refused(problem);
  await call(ctx, "POST", root + "/what-ifs", { id, name: name.trim() });
  try {
    await call(ctx, "PUT", `/scenarios/${encodeURIComponent(id)}/what-if`, w);
  } catch (error) {
    throw new Refused(`The what-if "${name}" was created, but its change was not saved. Open What if to finish it. ${error instanceof Error ? error.message : String(error)}`);
  }
  done(ctx, `Added "${name.trim()}": ${changeWords(change)}. Open What if to see it.`);
}

const monthName = (m: string) => formatPeriodLabel(m).split(" ")[0];
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const money = (c: number | null, none: string) => (c === null ? none : formatCents(c));

/** skl spending ["<line>"] [--year YYYY] [--plan "<name>"]: the app's own figures from GET /api/spending, as text. */
async function spendingVerb(argv: string[], ctx: AppContext, words: string[]): Promise<void> {
  const year = flag(argv, "--year");
  if (argv.includes("--year") && (!year || !/^\d{4}$/.test(year))) throw new Refused("Give the year as four digits, such as 2026.");
  const line = words.slice(1).join(" ").trim();
  const q = new URLSearchParams();
  if (year) q.set("year", year);
  if (line) q.set("line", line);
  if (argv.includes("--plan")) {
    const plan = flag(argv, "--plan");
    if (!plan?.trim() || plan.startsWith("--")) throw new Refused(`Give the budget year's name after --plan, such as --plan "2026".`);
    q.set("plan", plan.trim());
  }
  const r = await call<SpendingReport>(ctx, "GET", `/spending${q.size ? `?${q}` : ""}`);
  if (argv.includes("--json")) {
    ctx.out(JSON.stringify(r, null, 2));
    return;
  }
  const full = r.months.filter((m) => m !== r.partMonth?.month);
  const span = [
    full.length ? (full.length === 1 ? monthName(full[0]) : `${monthName(full[0])} through ${monthName(full[full.length - 1])}`) : "",
    r.partMonth ? `${monthName(r.partMonth.month)} 1 to ${r.partMonth.throughDay}` : "",
  ].filter(Boolean).join(", and ");
  const lastYear = String(Number(r.year) - 1);
  const partWords = r.partMonth ? `, with ${monthName(r.partMonth.month)} through the ${ordinal(r.partMonth.throughDay)}` : "";
  ctx.out(`${r.detail ? r.detail.line : "Spending"} in ${r.year}${r.partMonth ? " so far" : ""}: ${span}.`);
  ctx.out(r.budgetYear
    ? `Budget is for the same months${r.partMonth ? ` (${monthName(r.partMonth.month)}'s is the whole month's)` : ""}. Difference is budget minus spent; below zero is over budget.`
    : `No budget year for ${r.year}, so there is no budget to compare. To make one, open Budget and choose Set up budget.`);
  ctx.out(`Last year is the same ${r.detail ? "month" : "months"} of ${lastYear}${partWords}.`);
  ctx.out("");
  const none = r.budgetYear ? "no budget" : "no budget year";
  // The name column fits the longest line name, so the figures stay lined up.
  const width = Math.max(24, ...(r.detail ? [] : r.lines.map((l) => l.line.length + 2)));
  const row = (name: string, f: { spentCents: number; budgetCents: number | null; differenceCents: number | null; lastYearCents: number }) =>
    `${name.padEnd(width)}${formatCents(f.spentCents).padStart(14)}${money(f.budgetCents, none).padStart(15)}${money(f.differenceCents, "").padStart(15)}${formatCents(f.lastYearCents).padStart(15)}`;
  const heading = (first: string) => `${first.padEnd(width)}${"Spent".padStart(14)}${"Budget".padStart(15)}${"Difference".padStart(15)}${"Last year".padStart(15)}`;
  if (r.detail) {
    ctx.out(heading("Month"));
    for (const m of r.detail.months) ctx.out(row(`${monthName(m.month)}${m.partial ? " (so far)" : ""}`, m));
    ctx.out(row(r.partMonth ? "Year to date" : "Total", r.detail.totals));
    return;
  }
  ctx.out(heading("Line"));
  for (const l of r.lines) ctx.out(row(l.line, l));
  ctx.out(row("Total", r.totals));
}

/**
 * Runs one app verb. Returns false when the words are not an app verb (finance.ts then tries
 * its own). Throws Refused with plain words for anything the app or the input refuses.
 */
export async function runAppVerb(argv: string[], ctx: AppContext, today = new Date().toISOString().slice(0, 10)): Promise<boolean> {
  const words = positional(argv);
  const [cmd, sub, ...rest] = words;
  const friendlyWish = cmd === "wishlist" && sub === "add" && rest.length === 2;
  const appVerb = cmd === "spending" || cmd === "accounts" || cmd === "recurring" || cmd === "pot" || cmd === "file" || cmd === "sync" || cmd === "what-if" || friendlyWish || (cmd === "budget" && sub === "change");
  if (ctx.sample && appVerb) await assertSampleServer(ctx.base);

  if (cmd === "what-if") {
    await whatIfVerb(argv, ctx, today);
    return true;
  }
  if (cmd === "spending") {
    await spendingVerb(argv, ctx, words);
    return true;
  }
  if (friendlyWish) {
    const [name, amount] = rest;
    if (!name.trim()) throw new Refused("Give the wish-list item a name.");
    const costCents = dollars(amount);
    const priorityWord = flag(argv, "--priority");
    const asked = priorityWord === undefined ? null : Number(priorityWord);
    if (asked !== null && (!Number.isSafeInteger(asked) || asked < 0)) throw new Refused("Priority must be a whole number, zero or above.");
    const items = await call<WishlistItem[]>(ctx, "GET", "/wishlist");
    // Without --priority, after every existing item, as the Wish List screen adds one.
    const priority = asked ?? items.reduce((max, w) => Math.max(max, Number.isFinite(w.priority) ? w.priority : 0), 0) + 1;
    const id = freeId(name, items.map((item) => item.id));
    await call(ctx, "POST", "/wishlist", { id, name: name.trim(), costCents, kind: "wish", priority, targetDate: null, planningCategory: null });
    done(ctx, `Added "${name.trim()}" to the wish list for ${formatCents(costCents)}. Open Goals, Wish List to see it.`);
    return true;
  }

  if (cmd === "accounts" && !sub) {
    const [accounts, balances] = await Promise.all([call<Account[]>(ctx, "GET", "/accounts/manage"), call<{ accountId: string; balanceCents: number }[]>(ctx, "GET", "/account-balances")]);
    const bal = new Map(balances.map((b) => [b.accountId, b.balanceCents]));
    for (const a of accounts.filter((x) => !x.archived)) {
      const tags = [a.includeInSpend ? "counted" : "not counted", a.drawable === false ? "not drawable" : "", a.maaserPot ? "charity pot account" : "", a.savingsDestination ? `money put away: ${a.savingsDestination}` : ""].filter(Boolean);
      ctx.out(`${displayAccountName(a.name).padEnd(34)} ${formatCents(bal.get(a.id) ?? a.balanceCents ?? 0).padStart(14)}  ${tags.join(", ")}`);
    }
    return true;
  }

  if (cmd === "recurring" && sub === "list") {
    const choices = await call<{ label: string; amountCents?: number | null; cadence: Cadence | null; choice: string; accountId: string }[]>(ctx, "GET", "/recurring-choices");
    const accounts = await call<Account[]>(ctx, "GET", "/accounts/manage");
    const name = (id: string) => displayAccountName(accounts.find((a) => a.id === id)?.name ?? id);
    if (choices.length === 0) ctx.out("No marks yet. The Recurring screen lists what the app finds on its own.");
    for (const c of choices) {
      const amount = c.amountCents ? `charges of about ${formatCents(c.amountCents)}` : "every charge";
      ctx.out(c.choice === "recurring" ? `${c.label}: recurring, ${CADENCE_LABELS[c.cadence!].toLowerCase()}, ${amount}, on ${name(c.accountId)}` : `${c.label}: not recurring (hidden), ${amount}, on ${name(c.accountId)}`);
    }
    return true;
  }

  if (cmd === "recurring" && (sub === "mark" || sub === "unmark" || sub === "hide")) {
    const [merchant, amountWord, cadenceWord] = rest;
    if (!merchant) throw new Refused(APP_USAGE);
    const { key, rows } = await merchantRows(ctx, merchant);
    const account = await accountsByName(ctx, flag(argv, "--account"), new Set(rows.map((r) => r.accountId)));
    const label = flag(argv, "--label") ?? ((rows[0].payee ?? rows[0].merchant ?? key) as string);
    const amountCents = amountWord && amountWord.toLowerCase() !== "all" ? dollars(amountWord) : null;
    const where = `${label} on ${displayAccountName(account.name)}${amountCents ? `, charges of about ${formatCents(amountCents)}` : ""}`;
    if (sub === "unmark") {
      const q = new URLSearchParams({ payeeKey: key, accountId: account.id });
      if (amountCents) q.set("amountCents", String(amountCents));
      await call(ctx, "DELETE", `/recurring-choices?${q}`);
      done(ctx, `Removed the mark on ${where}. The Recurring screen shows what the app finds on its own.`);
      return true;
    }
    if (sub === "hide") {
      await call(ctx, "PUT", "/recurring-choices", { payeeKey: key, accountId: account.id, choice: "not_recurring", cadence: null, label, ...(amountCents ? { amountCents } : {}) });
      done(ctx, `Marked ${where} as not recurring. Show again: skl recurring unmark.`);
      return true;
    }
    if (!amountWord) throw new Refused("Say the amount in dollars, or all for every charge, then how often.");
    const cadence = cadenceOf(cadenceWord);
    await call(ctx, "PUT", "/recurring-choices", { payeeKey: key, accountId: account.id, choice: "recurring", cadence, label, ...(amountCents ? { amountCents } : {}) });
    done(ctx, `Marked ${where} as recurring, ${CADENCE_LABELS[cadence].toLowerCase()}.`);
    return true;
  }

  if (cmd === "budget" && sub === "change") {
    const [line, amountWord] = rest;
    if (!line || !amountWord) throw new Refused(APP_USAGE);
    const amountCents = dollars(amountWord);
    const from = flag(argv, "--from") ?? null;
    if (from && !/^\d{4}-\d{2}$/.test(from)) throw new Refused("--from takes a month as YYYY-MM, such as 2026-11.");
    const plan = await currentPlan(ctx, from ? `${from}-01` : today);
    await call(ctx, "POST", `/plans/${encodeURIComponent(plan.id)}/lines/${encodeURIComponent(line)}/change`, { fromMonth: from, amountCents });
    done(ctx, `${line}: ${formatCents(amountCents)} a month ${from ? `from ${from} on` : "every month of " + plan.name}.`);
    return true;
  }

  if (cmd === "pot" && sub === "floor") {
    const floorCents = dollars(rest[0] ?? "");
    await call(ctx, "POST", "/settings/maaser-floor", { floorCents });
    done(ctx, `The charity pot's account keeps at least ${formatCents(floorCents)}.`);
    return true;
  }
  if (cmd === "pot" && sub === "account") {
    const account = await accountsByName(ctx, rest[0], null);
    await call(ctx, "POST", `/accounts/${encodeURIComponent(account.id)}/maaser-pot`, { on: true });
    done(ctx, `${displayAccountName(account.name)} is the charity pot's account.`);
    return true;
  }

  if (cmd === "file") {
    const [merchant, category] = [sub, rest[0]];
    if (!merchant || !category) throw new Refused(APP_USAGE);
    const { key, rows } = await merchantRows(ctx, merchant);
    const txn = rows[0];
    const isTransfer = category.trim().toLowerCase() === "transfer";
    const all = argv.includes("--all");
    const note = "Set from the command line";
    const rule = all && key ? (isTransfer ? { priority: HAND_PRIORITY, payeeContains: key, action: "transfer", note } : { priority: HAND_PRIORITY, payeeContains: key, action: "categorize", toCategory: category, note }) : null;
    const adjustment = all ? null : { matchKind: "id", sourceTransactionId: txn.sourceTransactionId, action: isTransfer ? "transfer" : "recategorize", toCategory: isTransfer ? null : category, note };
    await call(ctx, "POST", "/categorizations", {
      sourceTransactionId: txn.sourceTransactionId,
      label: (txn.payee ?? txn.merchant ?? key) as string,
      fromCategory: txn.sourceCategory ?? "",
      toCategory: isTransfer ? "Transfer (not spending)" : category,
      rule,
      adjustment,
    });
    done(ctx, all ? `${txn.payee ?? txn.merchant}: every charge files as ${category} from now on (a rule).` : `${txn.payee ?? txn.merchant} on ${txn.date}, ${formatCents(txn.amountCents)}: filed as ${category}. Undo on the Transactions screen.`);
    return true;
  }

  if (cmd === "sync") {
    const r = await call<{ summary: { inserted: number; updated: number; accounts: number; errors: { message?: string }[]; signInNeeded: string[]; needsReconnect: boolean } }>(ctx, "POST", "/simplefin/sync");
    if (!r) return true;
    const s = r.summary;
    ctx.out(`Bank sync: ${s.inserted} new, ${s.updated} updated, ${s.accounts} accounts.`);
    for (const bank of s.signInNeeded ?? []) ctx.out(`Needs a sign-in on the Bridge: ${bank}`);
    if (s.needsReconnect) ctx.out("The bank connection needs a fresh setup token (Settings, Bank connection).");
    return true;
  }

  return false;
}

export function isRefusal(e: unknown): e is Refused {
  return e instanceof Refused;
}
