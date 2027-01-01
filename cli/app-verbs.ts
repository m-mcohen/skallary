// cli/app-verbs.ts -- the verbs that talk to the RUNNING app. Each one makes the same call a screen makes, against
// http://127.0.0.1:4321 (or --port), so nothing touches the database directly and nothing needs a
// build or a restart. The older verbs in finance.ts write the database file itself and stay as
// they were. Every verb says in plain words what it changed; a refusal prints the server's own
// words and exits 1; --dry-run prints the call without sending it.
import { parseDollarsToCents, formatCents, formatWholeDollars } from "../src/domain/money.js";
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
import { reopenInstruction } from "../server/idleStop.js";
import { SETUP_STEPS } from "../src/domain/setup-progress.js";
import { DRY_RUN_NOTE, LAYOUT_COMMANDS, LAYOUT_USAGE, runLayoutVerb } from "./layout-verbs.js";
import { REVIEW_USAGE, reviewArgsOrRefuse, runReviewVerb } from "./review-verbs.js";
import { POT_USAGE, runPotVerb } from "./pot-verbs.js";
import { formatMonthShort, formatPeriodLabel } from "../src/domain/period.js";
import { emptyBudgetWords, type EmptyBudgetPot, type EmptyBudgetWhatIf } from "../src/domain/forecast-view.js";
import type { SpendingReport } from "../src/domain/spending-report.js";
import { answerRange, limitFrom, periodWords, MAX_LIMIT, type MerchantsReport, type PeriodQuery, type TransactionsList } from "../src/domain/merchant-report.js";
import { householdExtras, type HouseholdExtras, type HouseholdFeatures } from "../src/domain/household-features.js";
import type { PageLayout } from "../src/domain/page-layout.js";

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

${POT_USAGE}

Reports
skl merchants ["<merchant>"] [<period>] [--line "<line>"]
Spending by merchant, as Reports shows it grouped by Merchant. One merchant shows each month.
Period: --month YYYY-MM, --year YYYY, or --from YYYY-MM-DD --to YYYY-MM-DD. Default: this year.

Transactions
skl transactions [--merchant "<merchant>"] [<period>] [--line "<line>"] [--limit N]
The transactions that count as spending, newest first. Default: this month, 100 rows.
Take totals from the last lines, not by adding rows. Period: as for skl merchants.

${REVIEW_USAGE}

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
skl what-if check "<name>"
Check shows the What if screen's verdict and figures for one what-if. It changes nothing.
Raise adds to the usual monthly amount. Set replaces it; zero cuts it. New adds a cost.

Forecast and runway
skl actuals rollup                                          (file)
skl forecast [--what-if "<name>"]
skl runway [--what-if "<name>"]
The Forecast screen's 24 months. --what-if counts one what-if, as picking it in the top bar does.

Bank
skl sync

${LAYOUT_USAGE}`;

const CADENCES = Object.keys(CADENCE_LABELS) as Cadence[];

/** The help lines for one first word, such as skl budget, or null when skl help has none. */
export function commandUsage(cmd: string | undefined): string | null {
  if (!cmd || cmd.startsWith("-")) return null;
  const lines = APP_USAGE.split("\n").filter((line) => line === `skl ${cmd}` || line.startsWith(`skl ${cmd} `));
  return lines.length ? [...lines, "Run skl help for every command."].join("\n") : null;
}

export function renderHouseholdUsage(extras: HouseholdExtras): string {
  return APP_USAGE.split("\n\n").filter((block) => !(!extras.goals && (block.startsWith("Goals\n") || block.startsWith("Wish list\n"))) && !(!extras.whatif && block.startsWith("What-ifs\n")) && !(!extras.charityPot && block.startsWith("HSA\n")))
    .map((block) => block.split("\n").filter((line) => extras.charityPot || !line.startsWith("skl pot "))
      .map((line) => !extras.whatif && /^skl (forecast|runway) /.test(line) ? line.split(" [")[0] : !extras.whatif && line.startsWith("The Forecast screen's 24 months.") ? "The Forecast screen's 24 months." : line).join("\n"))
    .join("\n\n");
}

export async function printHouseholdHelp(ctx: AppContext, readHousehold = true): Promise<void> {
  // The sample's own refusals (not running, not the sample) are passed on in their own words.
  if (readHousehold && ctx.sample) await assertSampleServer(ctx.base);
  let extras: HouseholdExtras | null = null;
  let sample = false;
  if (readHousehold) {
    try {
      sample = ctx.sample || await appIsSample(ctx.base);
      const [features, pages] = await Promise.all([call<HouseholdFeatures>(ctx, "GET", "/settings/household-features"), call<PageLayout>(ctx, "GET", "/settings/page-layout")]);
      extras = householdExtras(features, pages);
    } catch (error) {
      if (ctx.sample) throw error;
    }
  }
  if (extras) {
    if (sample) ctx.out(SAMPLE_BANNER);
    ctx.out(renderHouseholdUsage(extras));
    return;
  }
  ctx.out(readHousehold
    ? "Every command is shown because the app did not answer. Open it and run skl help again to see yours."
    : "Every command is shown because --db reads a file. Run skl help with the app open to see yours.");
  ctx.out(renderHouseholdUsage({ partner: true, charityPot: true, holidays: true, yearlyBills: true, taxEstimate: true, goals: true, whatif: true }));
}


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
  /** Set by runAppVerb when the app it reads holds the sample's invented data. */
  sampleData?: { shown: boolean };
}

/** The first line of every answer read from the sample. Nothing is added for real data. */
export const SAMPLE_BANNER = "Sample data (invented), not your own.";

/** --json output stays one valid JSON value: the sample's answer is wrapped with the banner. */
export function sampleJson(value: unknown, sampleData: boolean): unknown {
  return sampleData ? { sampleData: SAMPLE_BANNER, result: value } : value;
}

/** Structured output for --json. */
function json(ctx: AppContext, value: unknown): void {
  if (ctx.sampleData) ctx.sampleData.shown = true;
  ctx.out(JSON.stringify(sampleJson(value, ctx.sampleData !== undefined), null, 2));
}

/** Whether a fetch failed because nothing is listening at the address. */
function connectionRefused(error: unknown): boolean {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return cause?.code === "ECONNREFUSED";
}

/**
 * Whether the running app says it is the sample. When nothing is listening, the refusal says the
 * app is not open. When it does not say (another network error, a status
 * other than 200, or an answer without a yes or no), the command is refused before it reads or
 * changes anything, so the sample's figures never pass for real ones.
 */
async function appIsSample(base: string): Promise<boolean> {
  let sample: unknown;
  try {
    const res = await fetch(base + "/api/instance", { headers: { Connection: "close" }, signal: AbortSignal.timeout(5000) });
    if (res.status === 200) sample = (await res.json() as { sample?: unknown } | null)?.sample;
  } catch (error) {
    // Nothing listening at the address: the app is closed (it also closes itself when idle).
    if (connectionRefused(error)) throw new Refused(`Skallary is not open at ${base}, so nothing was read or changed. ${reopenInstruction("app")} Then try again.`);
    // Any other failure falls through to the refusal below.
  }
  if (typeof sample !== "boolean") throw new Refused(`The app at ${base} did not say whether it holds the sample or your own data, so nothing was read or changed. Check that the app is open at that address, then try again.`);
  return sample;
}

/**
 * What a verb says once its write is done. In a dry run, nothing was sent: it says so in plain
 * words, then what the result would be without --dry-run.
 */
function done(ctx: AppContext, text: string): void {
  if (!ctx.dryRun) return ctx.out(text);
  ctx.out(DRY_RUN_NOTE);
  ctx.out(`Without --dry-run, the result would be: ${text}`);
}

/** Reads always go to the app. In a dry run a change is not sent, and the verb's done() says what it would have done. */
async function call<T>(ctx: AppContext, method: string, path: string, body?: unknown): Promise<T> {
  if (ctx.dryRun && method !== "GET") return undefined as T;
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
    throw new Refused(ctx.base.startsWith("https:")
      ? `Skallary did not answer at ${ctx.base}. Check that this computer can reach it, then try again.`
      : `The app is not running at ${ctx.base}. Start it with run.bat, then try again.`);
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

/** `toPick` says how to name one account when several fit: the command's own way to narrow it. */
async function accountsByName(ctx: AppContext, part: string | undefined, among: Set<string> | null, toPick = 'Add --account "<name part>" to pick one.'): Promise<Account> {
  const accounts = await call<Account[]>(ctx, "GET", "/accounts/manage");
  let pool = accounts.filter((a) => !a.archived && (!among || among.has(a.id)));
  if (part) {
    const p = part.toLowerCase();
    pool = pool.filter((a) => a.name.toLowerCase().includes(p) || displayAccountName(a.name).toLowerCase().includes(p));
  }
  if (pool.length === 1) return pool[0];
  if (pool.length === 0) throw new Refused(part ? `No account named like "${part}".` : "No account found.");
  throw new Refused(`Several accounts fit${part ? ` "${part}"` : ""}: ${pool.map((a) => displayAccountName(a.name)).join(", ")}. ${toPick}`);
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
    const started = !!progress && SETUP_STEPS.some((step) => step !== "features" && progress[step] !== undefined);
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
  if (sub === "check") return whatIfCheckVerb(argv, ctx);
  if (sub !== "add" && sub !== "list") throw new Refused("Use skl what-if add, skl what-if list or skl what-if check.");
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

const dollarsWhole = (c: number) => formatWholeDollars(c);
const signedMonthly = (c: number) => `${c < 0 ? "-" : "+"}${formatWholeDollars(Math.abs(c))} a month`;

interface WhatIfCheck {
  budgetYear: { id: string; name: string };
  whatIf: { id: string; name: string };
  taxSetUpNeeded: boolean;
  verdict: { text: string } | null;
  salaryNeeded: { toLiveCents: number; takeHomeToLiveCents: number; toLiveAndHitGoalsCents: number; takeHomeToLiveAndHitGoalsCents: number } | null;
  ladder: { label: string; monthlyCents: number; salaryAfterCents: number; takeHomeAfterCents: number }[];
  rows: { position: number; on: boolean; label: string; monthlyCents: number | null }[];
  budgetBeforeCents: number;
  runway: { runwayMonths: number | null; crossZeroPeriod: string | null };
  horizonMonths: number;
}

/** skl what-if check "<name>": what the What if screen shows for one what-if. Reads only. */
async function whatIfCheckVerb(argv: string[], ctx: AppContext): Promise<void> {
  const name = positional(argv).slice(2).join(" ").trim();
  if (!name) throw new Refused('Name the what-if to check, such as skl what-if check "Rent up $200". skl what-if list shows them.');
  const r = await call<WhatIfCheck>(ctx, "GET", `/what-if-check?${new URLSearchParams({ name })}`);
  if (argv.includes("--json")) return json(ctx, r);
  ctx.out(`What-if "${r.whatIf.name}" (budget year: ${r.budgetYear.name}). Checking it changes nothing and does not turn it on.`);
  if (r.taxSetUpNeeded) ctx.out("No verdict yet: the verdict and the salary needed estimate federal tax, which needs your filing status and children. Set them up in Settings, Salary.");
  else if (r.verdict) ctx.out(r.verdict.text);
  else ctx.out("No verdict: this what-if has no salary of its own, and your current salary is not a yearly salary.");
  if (r.salaryNeeded) {
    const n = r.salaryNeeded;
    ctx.out("");
    ctx.out("Salary you would need (yearly base salary, before tax), priced for a usual month:");
    ctx.out(`To live: ${dollarsWhole(n.toLiveCents)} a year, leaving ${dollarsWhole(n.takeHomeToLiveCents)} a year take-home.`);
    ctx.out(`To live and hit goals: ${dollarsWhole(n.toLiveAndHitGoalsCents)} a year, leaving ${dollarsWhole(n.takeHomeToLiveAndHitGoalsCents)} a year take-home.`);
    ctx.out("");
    ctx.out("Step by step, each switched-on row in list order:");
    for (const [i, step] of r.ladder.entries()) {
      const cost = i === 0 ? `${dollarsWhole(step.monthlyCents)} a month` : signedMonthly(step.monthlyCents);
      ctx.out(`${step.label}: ${cost}. Salary needed ${dollarsWhole(step.salaryAfterCents)} a year; take-home ${dollarsWhole(step.takeHomeAfterCents)} a year.`);
    }
  }
  ctx.out("");
  ctx.out(`The rows, as the What if screen lists them (budget before these changes: ${formatCents(r.budgetBeforeCents)} a month):`);
  if (r.rows.length === 0) ctx.out("None yet.");
  for (const row of r.rows) ctx.out(`${row.position}. ${row.on ? "On " : "Off"}  ${row.label}${row.monthlyCents === null ? "" : `, ${formatCents(row.monthlyCents)} a month`}`);
  ctx.out("");
  const runway = r.runway.crossZeroPeriod === null || r.runway.runwayMonths === null
    ? `lasts past ${r.horizonMonths} months.`
    : `${r.runway.runwayMonths} month${r.runway.runwayMonths === 1 ? "" : "s"}, until ${formatMonthShort(r.runway.crossZeroPeriod)}.`;
  ctx.out(`Runway with this what-if: ${runway}`);
}

interface ForecastReport {
  budgetYear: { id: string; name: string };
  asOfDate: string;
  whatIf: { id: string; name: string } | null;
  horizonMonths: number;
  drawableCents: number;
  months: { period: string; incomeCents: number; costCents: number; netCents: number; drawableCents: number }[];
  runway: { runwayMonths: number | null; crossZeroPeriod: string | null };
  noIncomeRunwayMonths: number | null;
  avgMonthlyNetCents: number | null;
  income: { none: boolean; monthlyCents: number; fromPeriod: string; source: string };
  /** True when the budget has no costs at all, as the Forecast screen decides it. */
  budgetEmpty?: boolean;
  /** With an empty budget, what the charity pot still puts aside, as the Forecast screen says it. */
  emptyBudgetPot?: EmptyBudgetPot | null;
  /** With an empty budget, the what-if's own costs, as the Forecast screen says them. */
  emptyBudgetWhatIf?: EmptyBudgetWhatIf | null;
}

/** skl forecast and skl runway: the Forecast screen's figures, from GET /api/forecast. */
/** skl forecast and skl runway's words, checked before anything is sent anywhere. */
function forecastArgsOrRefuse(cmd: "forecast" | "runway", argv: string[]): void {
  // It reads the open app; --db names a file, which only the "(file)" commands read.
  if (argv.includes("--db")) throw new Refused(`skl ${cmd} reads the open app, as the Forecast screen does, not a database file. Start the app and run it without --db.`);
  const extra = positional(argv).slice(1);
  if (extra.length) throw new Refused(`skl ${cmd} reads the open app's budget, as the Forecast screen does, and takes no budget id. Drop "${extra.join(" ")}". To count a what-if, add --what-if "<name>".`);
}

async function forecastVerb(cmd: "forecast" | "runway", argv: string[], ctx: AppContext): Promise<void> {
  forecastArgsOrRefuse(cmd, argv);
  const q = new URLSearchParams();
  if (argv.includes("--what-if")) {
    const w = flag(argv, "--what-if");
    if (!w?.trim() || w.startsWith("--")) throw new Refused(`Give the what-if's name after --what-if, such as --what-if "Rent up $200".`);
    q.set("whatIf", w.trim());
  }
  const r = await call<ForecastReport>(ctx, "GET", `/forecast${q.size ? `?${q}` : ""}`);
  if (argv.includes("--json")) return json(ctx, r);
  const first = r.months[0]?.period;
  ctx.out(`The Forecast screen's ${r.horizonMonths} months from ${first ? formatPeriodLabel(first) : "next month"}, ${r.whatIf ? `with the what-if "${r.whatIf.name}" counted as if it were on` : "with no what-if on"}.`);
  ctx.out(`Drawable today: ${formatCents(r.drawableCents)}.`);
  ctx.out(r.income.none
    ? "Money in: none. No current salary is set, so nothing comes in. Add it under Settings, Salary."
    : `Money in: ${formatCents(r.income.monthlyCents)} a month from ${formatPeriodLabel(r.income.fromPeriod)}, from ${r.income.source}.`);
  const avg = r.avgMonthlyNetCents;
  const runwayWords = r.budgetEmpty
    ? `no budget yet. ${emptyBudgetWords(r.emptyBudgetPot ?? null, first ?? null, r.runway.crossZeroPeriod, r.emptyBudgetWhatIf ?? null)} Open the Budget screen and choose Set up budget.`
    : r.runway.crossZeroPeriod !== null
    ? `${r.runway.runwayMonths} month${r.runway.runwayMonths === 1 ? "" : "s"}. Drawable crosses zero in ${formatPeriodLabel(r.runway.crossZeroPeriod)}.`
    : avg !== null && avg >= 0
      ? `cash-flow positive. No runway limit found within the ${r.horizonMonths}-month projection.`
      : `lasts past ${r.horizonMonths} months. The balance is still falling, but it does not reach zero within the ${r.horizonMonths}-month projection.`;
  ctx.out(`Runway: ${runwayWords}`);
  // With an empty budget there is no runway to compare against, so no "If no money came in" line, as on the screen.
  if (!r.budgetEmpty) ctx.out(r.noIncomeRunwayMonths === null
    ? `If no money came in, it would last more than ${r.horizonMonths} months.`
    : `If no money came in, it would last ${r.noIncomeRunwayMonths} month${r.noIncomeRunwayMonths === 1 ? "" : "s"}.`);
  if (avg !== null) ctx.out(`Average monthly change in Drawable: ${formatCents(avg)}.`);
  ctx.out("");
  if (cmd === "runway") {
    ctx.out(`${"Month".padEnd(10)}${"Drawable".padStart(16)}`);
    for (const m of r.months) ctx.out(`${formatMonthShort(m.period).padEnd(10)}${formatCents(m.drawableCents).padStart(16)}`);
    return;
  }
  ctx.out(`${"Month".padEnd(10)}${"Money in".padStart(14)}${"Money out".padStart(14)}${"Net".padStart(14)}${"Drawable".padStart(16)}`);
  for (const m of r.months) {
    ctx.out(`${formatMonthShort(m.period).padEnd(10)}${formatCents(m.incomeCents).padStart(14)}${formatCents(m.costCents).padStart(14)}${formatCents(m.netCents).padStart(14)}${formatCents(m.drawableCents).padStart(16)}`);
  }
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
  if (argv.includes("--json")) return json(ctx, r);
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

/** Runs a check from the shared figures that refuses, and passes its words on as the CLI's own refusal. */
function askedWords(check: () => unknown): void {
  try {
    check();
  } catch (error) {
    throw new Refused(error instanceof Error ? error.message : String(error));
  }
}

/** The options every app command accepts, besides the ones a verb lists for itself. */
const GLOBAL_OPTIONS = ["--json", "--port", "--db", "--dry-run"];

/**
 * Refuses, before anything is sent, a `--` word that this verb does not take: a mistyped name, the
 * --name=value form (which the CLI does not read), or --merchant on skl merchants.
 */
function checkOptions(argv: string[], verb: "merchants" | "transactions"): void {
  const own = verb === "merchants" ? ["--month", "--year", "--from", "--to", "--line"] : ["--merchant", "--month", "--year", "--from", "--to", "--line", "--limit"];
  for (const word of argv) {
    if (!word.startsWith("--")) continue;
    const name = word.split("=")[0];
    if (verb === "merchants" && name === "--merchant") throw new Refused(`skl merchants takes the merchant's name without --merchant, such as skl merchants "Corner Grocer".`);
    if (![...own, ...GLOBAL_OPTIONS].includes(name)) throw new Refused(`skl ${verb} has no option ${name}. Its options: ${own.join(", ")}.`);
    if (word.includes("=")) throw new Refused(`Write ${name} ${word.slice(name.length + 1)}, with a space, not ${word}.`);
  }
}

/** The period, line and merchant arguments of skl merchants and skl transactions, as the route's query. A flag with no value is refused in the words the route would use. */
function answerQuery(argv: string[], today: string, names: { merchant?: boolean; limit?: boolean }): URLSearchParams {
  const q = new URLSearchParams();
  const given = (name: string) => {
    if (!argv.includes(name)) return undefined;
    const v = flag(argv, name);
    return v === undefined || v.startsWith("--") ? null : v;
  };
  for (const key of ["month", "year", "from", "to"] as const) {
    const v = given(`--${key}`);
    // An empty value is never a good date, so answerRange refuses it in its own words.
    if (v === null) askedWords(() => answerRange({ [key]: "" } as PeriodQuery, "month", today));
    else if (v !== undefined) q.set(key, v);
  }
  const line = given("--line");
  if (line === null) throw new Refused('Give the budget line after --line, such as --line "Groceries".');
  if (line !== undefined) q.set("line", line);
  if (names.merchant) {
    const merchant = given("--merchant");
    if (merchant === null) throw new Refused('Give the name after --merchant, such as --merchant "Corner Grocer".');
    if (merchant !== undefined) q.set("merchant", merchant);
  }
  if (names.limit) {
    const limit = given("--limit");
    if (limit === null) askedWords(() => limitFrom("none"));
    else if (limit !== undefined) q.set("limit", limit);
  }
  return q;
}

/** skl merchants ["<merchant>"]: the Reports screen's Spending tab grouped by Merchant, from GET /api/merchant-spending. */
async function merchantsVerb(argv: string[], ctx: AppContext, words: string[], today: string): Promise<void> {
  checkOptions(argv, "merchants");
  const q = answerQuery(argv, today, {});
  const merchant = words.slice(1).join(" ").trim();
  if (merchant) q.set("merchant", merchant);
  const r = await call<MerchantsReport>(ctx, "GET", `/merchant-spending${q.size ? `?${q}` : ""}`);
  if (argv.includes("--json")) return json(ctx, r);
  const period = periodWords({ from: r.from, to: r.to }, r.today);
  const lineWords = r.line ? ` Budget line: ${r.line}.` : "";
  const d = r.detail;
  if (d) {
    if (d.purchasesCents === 0 && d.refundsCents === 0) {
      ctx.out(`No spending at ${d.merchant}${r.line ? ` on ${r.line}` : ""} in ${period}.`);
      return;
    }
    ctx.out(`Spending at ${d.merchant}, ${period}.${lineWords}`);
    ctx.out("");
    // A month after today with no money is not worth a row; a later month that has money still prints.
    const months = [...d.months];
    while (months.length > 0 && months[months.length - 1].month > r.today.slice(0, 7) && months[months.length - 1].spentCents === 0) months.pop();
    const soFar = months.length > 0 && months[months.length - 1].month === r.today.slice(0, 7) && r.to > r.today ? months[months.length - 1].month : null;
    // A range that crosses a year names the year, so two Marches cannot be mistaken for one.
    const manyYears = new Set(d.months.map((m) => m.month.slice(0, 4))).size > 1;
    const label = (m: { month: string }) => `${manyYears ? formatPeriodLabel(m.month) : monthName(m.month)}${m.month === soFar ? " (so far)" : ""}`;
    const width = Math.max(24, ...months.map((m) => label(m).length + 2));
    const row = (name: string, spent: string) => `${name.padEnd(width)}${spent.padStart(14)}`;
    ctx.out(row("Month", "Spent"));
    for (const m of months) ctx.out(row(label(m), formatCents(m.spentCents)));
    ctx.out(row("Total", formatCents(d.spentCents)));
    ctx.out(`${d.charges} ${d.charges === 1 ? "charge" : "charges"}.${d.refundsCents !== 0 ? ` Purchases ${formatCents(d.purchasesCents)}, refunds ${formatCents(-d.refundsCents)}.` : ""}`);
    return;
  }
  if (r.merchants.length === 0 && r.refundsCents === null) {
    ctx.out(`No spending${r.line ? ` on ${r.line}` : ""} in ${period}.`);
    return;
  }
  ctx.out(`Spending by merchant, ${period}.${lineWords}`);
  ctx.out("");
  // The name column fits the longest merchant name, so the figures stay lined up and no name is cut.
  const width = Math.max(24, ...r.merchants.map((m) => m.merchant.length + 2));
  const row = (name: string, spent: string, charges: string, share: string) => `${name.padEnd(width)}${spent.padStart(14)}${charges.padStart(10)}${share.padStart(8)}`.trimEnd();
  ctx.out(row("Merchant", "Spent", "Charges", "Share"));
  for (const m of r.merchants) ctx.out(row(m.merchant, formatCents(m.spentCents), String(m.charges), m.share));
  if (r.refundsCents !== null) ctx.out(row("Refunds and credits", formatCents(r.refundsCents), "", ""));
  ctx.out(row("Total", formatCents(r.totalCents), "", ""));
  if (r.refundsCents !== null) {
    ctx.out("");
    ctx.out("Each merchant's figure is its purchases. Money that came back is on the Refunds and credits row. Name a merchant to see its total after refunds.");
  }
}

/** skl transactions: the rows that count as spending, from GET /api/transaction-list. */
async function transactionsVerb(argv: string[], ctx: AppContext, words: string[], today: string): Promise<void> {
  checkOptions(argv, "transactions");
  const q = answerQuery(argv, today, { merchant: true, limit: true });
  if (words.length > 1) throw new Refused(`skl transactions takes no name. Drop "${words.slice(1).join(" ")}". To narrow it, add --merchant "<merchant>" or --line "<line>".`);
  const r = await call<TransactionsList>(ctx, "GET", `/transaction-list${q.size ? `?${q}` : ""}`);
  if (argv.includes("--json")) return json(ctx, r);
  const period = periodWords({ from: r.from, to: r.to }, r.today);
  ctx.out(`Transactions that count as spending, ${period}.${r.merchant ? ` Merchant: ${r.merchant}.` : ""}${r.line ? ` Budget line: ${r.line}.` : ""}`);
  ctx.out("");
  if (r.count === 0) {
    ctx.out(`No spending in ${period}.`);
  } else {
    const merchantWidth = Math.max(24, ...r.rows.map((x) => x.merchant.length + 2));
    const lineWidth = Math.max(6, ...r.rows.map((x) => x.line.length + 2));
    const row = (date: string, merchant: string, amount: string, line: string, account: string) =>
      `${date.padEnd(12)}${merchant.padEnd(merchantWidth)}${amount.padStart(12)}  ${line.padEnd(lineWidth)}${account}`.trimEnd();
    ctx.out(row("Date", "Merchant", "Amount", "Line", "Account"));
    for (const x of r.rows) ctx.out(row(x.date, x.merchant, formatCents(x.amountCents), x.line, x.account));
    if (r.rows.length < r.count) ctx.out(`Showing the newest ${r.rows.length} of ${r.count}.${r.count > MAX_LIMIT ? "" : ` Add --limit ${r.count} to see them all.`}`);
    ctx.out(`${r.count} ${r.count === 1 ? "transaction" : "transactions"}, total ${formatCents(r.totalCents)}.`);
  }
  if (r.leftOut > 0) {
    ctx.out(r.leftOut === 1
      ? "1 other row in this period is not spending (a transfer, income, or an account that is not counted). The Transactions screen shows it; choose Show transfers if it is a transfer."
      : `${r.leftOut} other rows in this period are not spending (transfers, income, or accounts that are not counted). The Transactions screen shows them; choose Show transfers to see transfers.`);
  }
}

/**
 * Runs one app verb. Returns false when the words are not an app verb (finance.ts then tries
 * its own). Throws Refused with plain words for anything the app or the input refuses.
 */
export async function runAppVerb(argv: string[], ctx: AppContext, today = new Date().toISOString().slice(0, 10)): Promise<boolean> {
  const sampleLine = { sample: false, shown: false };
  try {
    return await runVerb(argv, ctx, today, sampleLine);
  } catch (error) {
    // In the sample, a refusal starts with the sample line too, once; --json keeps its one JSON value.
    if (isRefusal(error) && sampleLine.sample && !sampleLine.shown && !argv.includes("--json")) ctx.out(SAMPLE_BANNER);
    throw error;
  }
}

async function runVerb(argv: string[], ctx: AppContext, today: string, sampleLine: { sample: boolean; shown: boolean }): Promise<boolean> {
  const words = positional(argv);
  const [cmd, sub, ...rest] = words;
  const friendlyWish = cmd === "wishlist" && sub === "add" && rest.length === 2;
  const appVerb = cmd === "review" || cmd === "spending" || cmd === "merchants" || cmd === "transactions" || cmd === "forecast" || cmd === "runway" || cmd === "accounts" || cmd === "recurring" || cmd === "pot" || cmd === "file" || cmd === "sync" || cmd === "what-if" || cmd === "hsa" || friendlyWish || (cmd === "budget" && sub === "change") || (LAYOUT_COMMANDS.includes(cmd) && !(cmd === "pack" && sub === "check"));
  // The sample commands window reaches only the sample, so its refusals of the words start with the sample line.
  sampleLine.sample = appVerb && ctx.sample === true;
  if (cmd === "forecast" || cmd === "runway") forecastArgsOrRefuse(cmd, argv);
  if (cmd === "review") reviewArgsOrRefuse(argv);
  if (ctx.sample && appVerb) await assertSampleServer(ctx.base);
  if (appVerb && (ctx.sample || await appIsSample(ctx.base))) {
    // The banner goes first, once, before whatever the verb prints.
    sampleLine.sample = true;
    const sampleData = sampleLine;
    const out = ctx.out;
    ctx = { ...ctx, sampleData, out: (line) => { if (!sampleData.shown) { sampleData.shown = true; out(SAMPLE_BANNER); } out(line); } };
  }
  if (await runLayoutVerb(argv, ctx, { call, done, flag, positional, json })) return true;

  if (await runPotVerb(argv, ctx, today, { call, done, flag, positional, json, accountsByName })) return true;
  if (cmd === "review") {
    await runReviewVerb(argv, ctx, { call, done, flag, positional, json });
    return true;
  }
  if (cmd === "what-if") {
    await whatIfVerb(argv, ctx, today);
    return true;
  }
  if (cmd === "spending") {
    await spendingVerb(argv, ctx, words);
    return true;
  }
  if (cmd === "merchants") {
    await merchantsVerb(argv, ctx, words, today);
    return true;
  }
  if (cmd === "transactions") {
    await transactionsVerb(argv, ctx, words, today);
    return true;
  }
  if (cmd === "forecast" || cmd === "runway") {
    await forecastVerb(cmd, argv, ctx);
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
    // Only the household's own marks; the Recurring screen adds the charges the app finds on its own.
    ctx.out(choices.length === 0
      ? "You have not marked any charge yourself. The Recurring screen also lists the charges the app finds on its own."
      : "Your own marks. The Recurring screen also lists the charges the app finds on its own.");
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
      // Read first, in a dry run too: a mark that is not there is refused, never reported as removed.
      const marks = await call<{ payeeKey: string; accountId: string; amountCents?: number | null }[]>(ctx, "GET", "/recurring-choices");
      if (!marks.some((c) => c.payeeKey === key && c.accountId === account.id && (c.amountCents || null) === (amountCents || null))) {
        throw new Refused(`There is no mark on ${where} to remove, so nothing was changed. skl recurring list shows the marks you made.`);
      }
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
    if (!line || !amountWord) throw new Refused(commandUsage("budget") ?? APP_USAGE);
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
    const account = await accountsByName(ctx, rest[0], null, "Type more of the account's name to pick one.");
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
    const r = await call<{ summary: { inserted: number; updated: number; accounts: number; errors: { message?: string }[]; signInNeeded: string[]; needsReconnect: boolean } }>(ctx, "POST", "/bank/sync");
    if (ctx.dryRun) {
      ctx.out(DRY_RUN_NOTE);
      ctx.out("Without --dry-run, the app would ask your bank for new transactions and balances.");
      return true;
    }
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
