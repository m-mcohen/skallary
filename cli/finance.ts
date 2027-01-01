// cli/finance.ts
import { mkdirSync } from "node:fs";
import { openSampleUrl, sampleStartFile } from "../server/platform.js";
import { dirname } from "node:path";
import { NodeRepository } from "../src/data/repo.node.js";
import { dbFile } from "../src/data/data-folder.node.js";
import { rollupMonthly } from "../src/domain/rollups.js";
import { prepareTransactions } from "../src/domain/pipeline.js";
import { parseDollarsToCents, formatCents } from "../src/domain/money.js";
import { goalStatus, goalFunding, goalThisMonthCents, goalLinkConflict, formatProgressPct, isGoalType, GOAL_TEMPLATES } from "../src/domain/goals.js";
import { withEffectiveInclude } from "../src/domain/account-filter.js";
import { readHealthInput } from "../src/data/health-input.node.js";
import { householdFromSetting, includePartnerFromSetting, HOUSEHOLD_KEY, INCLUDE_PARTNER_KEY } from "../src/domain/household.js";
import { rememberHouseholdPeople } from "../src/domain/account-display.js";
import type { Goal, GoalAccountLink, WishlistItem } from "../src/domain/plan-types.js";
import { APP_USAGE, commandUsage, isRefusal, runAppVerb, printHouseholdHelp, SAMPLE_BANNER, sampleJson } from "./app-verbs.js";
import { SAMPLE_STAMP_KEY } from "../src/domain/sample-data.js";
import { runWhy } from "./why.js";
import { sampleMode, assertSampleDb, assertSampleServer } from "./sample-mode.js";

import { OlderDatabaseError } from "../src/data/migrate.node.js";
import { DataMovedError, dbFileHere, movedTo } from "../src/data/moved.node.js";

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
/** Runs a step that needs to know where the data is; a moved database's own words end the command. */
function whereDataIs<T>(find: () => T): T {
  try { return find(); }
  catch (error) {
    if (!(error instanceof DataMovedError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}
/** The address app commands talk to: the sample, a named port, the data's new home, or this computer. */
function appBase(): string {
  const port = sample?.port ?? arg("--port") ?? process.env.FINANCE_PORT;
  return (port ? null : whereDataIs(() => movedTo())) ?? `http://127.0.0.1:${port ?? "4321"}`;
}
function openRepo(): NodeRepository {
  const db = sample ? dbFile(sample.base) : (arg("--db") ?? whereDataIs(() => dbFileHere()));
  if (sample) {
    try { assertSampleDb(db); }
    catch (error) {
      if (!isRefusal(error)) throw error;
      console.error(error.message);
      process.exit(1);
    }
  }
  mkdirSync(dirname(db), { recursive: true });
  try {
    const repo = new NodeRepository(db);
    sampleData = repo.getSetting(SAMPLE_STAMP_KEY) === "true";
    // Account names drop the household's own names, as the screens show them.
    rememberHouseholdPeople(householdFromSetting(repo.getSetting(HOUSEHOLD_KEY)));
    return repo;
  } catch (error) {
    if (!(error instanceof OlderDatabaseError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}
// The screens read accounts through GET /api/accounts, which applies the
// include-the-partner's-accounts setting. Every figure the CLI computes reads
// them the same way, or its numbers disagree with the app's. `account list`
// alone reads them raw, because it shows the stored switches.
/** Monthly actuals from prepared rows: rules, the transfer matcher and the user's corrections first, as the screens do. */
function preparedActuals(repo: NodeRepository) {
  const accounts = effectiveAccounts(repo);
  const mapping = repo.getCategoryMappings();
  const prepared = prepareTransactions(repo.getTransactions(), { rules: repo.getCategorizationRules(), adjustments: repo.getTransactionAdjustments(), accounts, mapping, health: readHealthInput(repo) });
  return rollupMonthly(prepared, accounts, mapping);
}

function effectiveAccounts(repo: NodeRepository) {
  return withEffectiveInclude(repo.getAccounts(), includePartnerFromSetting(repo.getSetting(INCLUDE_PARTNER_KEY)));
}

const USAGE = APP_USAGE;

/** True once openRepo has opened a database stamped as the sample's. */
let sampleData = false;
let bannerShown = false;
/** A line of a file command's answer; the sample's answers start with the banner. */
function print(line: string): void {
  if (sampleData && !bannerShown) { bannerShown = true; console.log(SAMPLE_BANNER); }
  console.log(line);
}
/** A file command's JSON answer, kept one valid JSON value for the sample. */
function printJson(value: unknown, indent?: number): void {
  bannerShown = true;
  console.log(JSON.stringify(sampleJson(value, sampleData), null, indent));
}

const [cmd, sub, ...rest] = process.argv.slice(2);
function sampleModeOrExit(): ReturnType<typeof sampleMode> {
  try {
    return sampleMode(process.env);
  } catch (error) {
    if (!isRefusal(error)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}
const sample = sampleModeOrExit();
if (sample && process.argv.some((word) => /^(--port|--db)(=|$)/.test(word))) {
  console.error("In the sample commands window, commands only reach the sample.");
  process.exit(1);
}

if (cmd === "help" || cmd === "--help" || cmd === "-h") {
  try {
    await printHouseholdHelp({ base: appBase(), sample: sample !== null, dryRun: false, out: console.log }, !arg("--db"));
  } catch (e) {
    // The sample's refusal (not running, not the sample) in its own words, not a stack trace.
    if (!isRefusal(e)) throw e;
    console.error(e.message);
    process.exitCode = 1;
  }
  // Not process.exit() after a refusal: see the note on runAppVerb below.
  if (process.exitCode !== 1) process.exit(0);
} else if (cmd === "--open-sample") {
  try {
    if (!sample) throw new Error(`Open the sample with ${sampleStartFile()}.`);
    await assertSampleServer(`http://127.0.0.1:${sample.port}`);
    await openSampleUrl();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
} else {
// Not in the usage text on purpose.
if (cmd === "why") {
  await runWhy();
  process.exit(0);
}

// The app verbs first (cli/app-verbs.ts): they talk to the running app, as the screens do.
let handledByApp = false;
try {
  handledByApp = await runAppVerb(process.argv.slice(2), {
    base: appBase(),
    sample: sample !== null,
    dryRun: process.argv.includes("--dry-run"),
    out: (line) => console.log(line),
  });
} catch (e) {
  if (!isRefusal(e)) throw e;
  console.error(e.message);
  // Not process.exit(): on Windows, exiting while a fetch socket is still closing trips a
  // libuv assertion (UV_HANDLE_CLOSING) and the process can hang. The exit code is set and
  // the loop drains on its own.
  process.exitCode = 1;
  handledByApp = true;
}

if (handledByApp) {
  // Done.
} else if (cmd === "actuals" && sub === "rollup") {
  const repo = openRepo();
  const rollups = preparedActuals(repo);
  if (process.argv.includes("--json")) printJson(rollups, 2);
  else for (const r of rollups) print(`${r.period}  ${r.planningCategory.padEnd(20)} ${r.kind === "expense" ? "-" : "+"}${r.amountCents}`);
} else if (cmd === "plan" && sub === "create") {
  const [id, name, startDate, endDate] = rest;
  if (!id || !name || !startDate || !endDate) {
    console.error(USAGE);
    process.exit(1);
  }
  const repo = openRepo();
  const plan = repo.createPlan({ id, name, startDate, endDate });
  printJson(plan);
} else if (cmd === "plan" && sub === "list") {
  const repo = openRepo();
  const plans = repo.listPlans();
  if (process.argv.includes("--json")) printJson(plans, 2);
  else for (const p of plans) print(`${p.id}  ${p.name.padEnd(24)} ${p.startDate} .. ${p.endDate}`);
} else if (cmd === "budget" && sub === "set") {
  const [planId, category, dollars] = rest;
  if (!planId || !category || !dollars) {
    console.error(USAGE);
    process.exit(1);
  }
  const repo = openRepo();
  const period = arg("--period") ?? null;
  const amountCents = parseDollarsToCents(dollars);
  repo.setBudgetLine({ planId, planningCategory: category, period, amountCents });
  printJson({ planId, planningCategory: category, period, amountCents });
} else if (cmd === "account" && sub === "list") {
  const repo = openRepo();
  const accounts = repo.getAccounts().map((a) => ({
    id: a.id, name: a.name, institution: a.institution, includeInSpend: a.includeInSpend,
  }));
  if (process.argv.includes("--json")) printJson(accounts, 2);
  else for (const a of accounts) print(`${a.id}  ${(a.name ?? "").padEnd(24)} ${(a.institution ?? "").padEnd(20)} include_in_spend=${a.includeInSpend}`);
} else if (cmd === "account" && (sub === "exclude" || sub === "include")) {
  const [accountId] = rest;
  if (!accountId) {
    console.error(USAGE);
    process.exit(1);
  }
  const repo = openRepo();
  repo.setAccountIncludeInSpend(accountId, sub === "include");
  printJson({ id: accountId, includeInSpend: sub === "include" });
} else if (cmd === "goal" && sub === "add") {
  const [id, name, targetDollars, maybeDate] = rest;
  if (!id || !name || !targetDollars) {
    console.error(USAGE);
    process.exit(1);
  }
  // The target date is optional (0018): positional if it looks like a date, else --date, else none.
  const targetDate = maybeDate && /^\d{4}-\d{2}-\d{2}$/.test(maybeDate) ? maybeDate : (arg("--date") ?? null);
  const goalType = arg("--type") ?? "savings";
  if (!isGoalType(goalType)) {
    console.error(`Unknown goal type "${goalType}". One of: ${GOAL_TEMPLATES.map((t) => t.type).join(", ")}`);
    process.exit(1);
  }
  const repo = openRepo();
  const currentDollars = arg("--current");
  const plannedDollars = arg("--planned");
  const goal: Goal = {
    id,
    name,
    goalType,
    targetAmountCents: parseDollarsToCents(targetDollars),
    targetDate,
    priority: Number(arg("--priority") ?? "0"),
    currentAmountCents: currentDollars ? parseDollarsToCents(currentDollars) : 0,
    plannedMonthlyCents: plannedDollars ? parseDollarsToCents(plannedDollars) : 0,
    notes: arg("--notes") ?? "",
    archivedAt: null,
  };
  repo.upsertGoal(goal);
  printJson(goal);
} else if (cmd === "goal" && sub === "list") {
  // Same composition the Goals tab makes: funding from linked accounts, then status.
  const repo = openRepo();
  const asOf = new Date().toISOString().slice(0, 10);
  const accounts = effectiveAccounts(repo);
  const balances = repo.getAccountBalances();
  const links = repo.listGoalAccountLinks();
  const txns = repo.getTransactions();
  const statuses = repo.listGoals().map((g) => {
    const funding = goalFunding(g, links, accounts, balances);
    const thisMonth = goalThisMonthCents(funding, txns, asOf.slice(0, 7));
    return { ...goalStatus(g, funding.savedCents, asOf, thisMonth), funding };
  });
  if (process.argv.includes("--json")) printJson(statuses, 2);
  else
    for (const s of statuses) {
      const needed = s.recommendedMonthlyCents === null ? "-" : formatCents(s.recommendedMonthlyCents);
      print(
        `${s.goal.id}  ${s.goal.name.padEnd(24)} saved=${formatCents(s.savedCents)} of ${formatCents(s.goal.targetAmountCents)} (${formatProgressPct(s.progressPct)}) planned=${formatCents(s.goal.plannedMonthlyCents)}/mo needed=${needed}/mo finish=${s.forecastPeriod ?? "-"} status=${s.status}${s.goal.archivedAt ? " archived" : ""}${costText(s.goal)}`
      );
    }
} else if (cmd === "goal" && (sub === "link" || sub === "unlink")) {
  const [goalId, accountId, mode, dollars] = rest;
  const badLink = sub === "link" && (!goalId || !accountId || (mode !== "entire" && mode !== "fixed") || (mode === "fixed" && !dollars));
  const badUnlink = sub === "unlink" && (!goalId || !accountId);
  if (badLink || badUnlink) {
    console.error(USAGE);
    process.exit(1);
  }
  const repo = openRepo();
  if (!repo.listGoals().some((g) => g.id === goalId)) {
    console.error(`No such goal: ${goalId}`);
    process.exit(1);
  }
  const others = repo.listGoalAccountLinks().filter((l) => l.goalId === goalId && l.accountId !== accountId);
  const next: GoalAccountLink[] =
    sub === "unlink"
      ? others
      : [...others, { goalId, accountId, mode: mode as GoalAccountLink["mode"], amountCents: mode === "fixed" ? parseDollarsToCents(dollars) : null }];
  const conflict = goalLinkConflict(goalId, next, repo.listGoalAccountLinks());
  if (conflict) {
    console.error(conflict);
    process.exit(1);
  }
  try {
    repo.replaceGoalAccountLinks(goalId, next);
  } catch (e: any) {
    const unique = typeof e?.code === "string" && e.code.startsWith("SQLITE_CONSTRAINT") && /UNIQUE/.test(String(e.message));
    console.error(unique ? "That account already funds another goal with its entire balance." : String(e?.message ?? e));
    process.exit(1);
  }
  printJson(repo.listGoalAccountLinks().filter((l) => l.goalId === goalId));
} else if (cmd === "wishlist" && sub === "add") {
  // One-time items: a name, a cost and a place in the order; never planned, dated or on a line.
  const [id, name, costDollars] = rest;
  if (!id || !name || !costDollars) {
    console.error(USAGE);
    process.exit(1);
  }
  const repo = openRepo();
  const item: WishlistItem = {
    id,
    name,
    costCents: parseDollarsToCents(costDollars),
    kind: "wish",
    targetDate: null,
    priority: Number(arg("--priority") ?? "0"),
    planningCategory: null,
  };
  repo.upsertWishlistItem(item);
  printJson(item);
} else if (cmd === "wishlist" && sub === "list") {
  const repo = openRepo();
  const items = repo.listWishlistItems();
  if (process.argv.includes("--json")) printJson(items, 2);
  else for (const i of items) print(`${i.priority}. ${i.name.padEnd(24)} cost=${formatCents(i.costCents)}`);
} else {
  // A known first word with a missing or unknown next word gets its own commands, not the whole list.
  console.error(commandUsage(cmd) ?? USAGE);
  process.exit(1);
}

}

/** " cost=$200.00/mo started 2026-10" -- a goal's ongoing cost, when it has one. */
function costText(g: { ongoingMonthlyCents?: number; ongoingStartedPeriod?: string | null }): string {
  const cost = g.ongoingMonthlyCents ?? 0;
  if (cost <= 0) return "";
  return ` cost=${formatCents(cost)}/mo${g.ongoingStartedPeriod ? ` started ${g.ongoingStartedPeriod}` : ""}`;
}

