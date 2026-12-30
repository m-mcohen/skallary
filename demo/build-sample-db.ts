// demo/build-sample-db.ts
//
// Builds the sample database from the migrations and the demo household, through the app's
// own repository and settings methods.
//
//   npx tsx demo/build-sample-db.ts                    -> %LOCALAPPDATA%\skallary-sample\skallary\finance.db
//   npx tsx demo/build-sample-db.ts --test-dir <path>  -> <path>\skallary\finance.db, <path> inside the temp folder
//   (an earlier sample is found by the app's own folder rule, src/data/data-folder.node.ts,
//   so one built under <path>\finance\ is removed and the new one is built under skallary\)
//   either one with --walkthrough                      -> (default folder %LOCALAPPDATA%\skallary-walkthrough) the setup walk-through: the stamp, the walk-through
//                                                         flag and the interview's answers only (household, pay,
//                                                         tax, charity pot, holidays); no accounts, transactions,
//                                                         budget, yearly bills, goals, wish list or what-ifs, and
//                                                         no interview step marked done
//   either one with --if-needed                        -> the filled sample, built only if the folder has none
//                                                         (a walk-through left there is replaced)
//   either one with --end-month YYYY-MM                -> the twenty-four months ending there (default: this
//                                                         month, up to today, so a sample built today looks current)
//
// Any other destination is refused, and so is anything that is, or sits inside, the real
// app's folders (%LOCALAPPDATA%\skallary and %LOCALAPPDATA%\finance) in any spelling. The first thing written is the
// setting sample_data = "true"; a database already at the destination is replaced only when
// it carries that stamp. Refusals exit with code 2 and change nothing.
import Database from "better-sqlite3";
import { existsSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { ACCOUNT_IDS, buildDemo, householdOf } from "./household.js";
import { SAMPLE_BUILD_KEY, SAMPLE_STAMP_KEY, SAMPLE_WALKTHROUGH_KEY } from "../src/domain/sample-data.js";
import { randomUUID } from "node:crypto";
import { localDateIso } from "../src/domain/period.js";
import { addMonths } from "../src/domain/scenario.js";
import { writeYearly } from "./write-yearly.js";
import { writeSampleHistory } from "./sample-history.js";
import { loadSampleBank } from "./sample-bank.js";
import { DATA_FOLDER, OLD_DATA_FOLDER, dbFile, sampleBuildBase } from "../src/data/data-folder.node.js";

/** The samples' own base folders inside %LOCALAPPDATA%, beside (never inside) the app's data folder:
 *  the filled sample, and the setup walk-through, kept apart so neither start finds the other's data. */
const SAMPLE_FOLDER = "skallary-sample";
const WALKTHROUGH_FOLDER = "skallary-walkthrough";

const USAGE = "Usage: npx tsx demo/build-sample-db.ts [--walkthrough | --if-needed] [--test-dir <a folder inside the temp folder>] [--end-month YYYY-MM]";

function refuse(message: string): never {
  console.error(message);
  process.exit(2);
}

/** The path as the file system knows it: the nearest existing folder made real, in one letter case on Windows. */
function canonical(p: string): string {
  let head = resolve(p);
  const rest: string[] = [];
  while (!existsSync(head) && dirname(head) !== head) {
    rest.unshift(basename(head));
    head = dirname(head);
  }
  const real = join(existsSync(head) ? realpathSync.native(head) : head, ...rest);
  return process.platform === "win32" ? real.toLowerCase() : real;
}

/** True when `child` is `parent` itself or anywhere below it. */
function within(child: string, parent: string): boolean {
  const r = relative(parent, child);
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
}

/** --walkthrough, and the two options with a value, each at most once; anything else is refused. */
function parseArgs(argv: string[]): { testDir?: string; endMonth?: string; walkthrough?: boolean; ifNeeded?: boolean } {
  const out: { testDir?: string; endMonth?: string; walkthrough?: boolean; ifNeeded?: boolean } = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--walkthrough" && !out.walkthrough && !out.ifNeeded) {
      out.walkthrough = true;
      i -= 1;
      continue;
    }
    if (argv[i] === "--if-needed" && !out.ifNeeded && !out.walkthrough) {
      out.ifNeeded = true;
      i -= 1;
      continue;
    }
    const [flag, value] = [argv[i], argv[i + 1]];
    if (!value) return refuse(USAGE);
    if (flag === "--test-dir" && out.testDir === undefined) out.testDir = value;
    else if (flag === "--end-month" && out.endMonth === undefined && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) out.endMonth = value;
    else return refuse(USAGE);
  }
  return out;
}

function destination(testDir: string | undefined, live: string | undefined, walkthrough: boolean): string {
  if (!live) return refuse("LOCALAPPDATA is not set, so the sample folder cannot be found.");
  const liveBase = canonical(live);
  let base: string;
  if (testDir === undefined) {
    base = join(live, walkthrough ? WALKTHROUGH_FOLDER : SAMPLE_FOLDER);
  } else {
    base = testDir;
    const temp = canonical(tmpdir());
    const c = canonical(base);
    if (c === temp || !within(c, temp)) return refuse("A test folder must be inside the system temp folder.");
  }
  // Never the real app's folder: its base (where the data folder lives) or anything inside
  // either data folder, whichever one the rule picks today.
  const c = canonical(base);
  if (c === liveBase || within(c, join(liveBase, DATA_FOLDER)) || within(c, join(liveBase, OLD_DATA_FOLDER))) {
    return refuse("That is the real app's folder. The sample is never built there.");
  }
  return resolve(base);
}

/** Refuses unless the database at `file` carries the sample stamp. */
function assertStampedOrAbsent(file: string): void {
  if (!existsSync(file)) return;
  let stamped = false;
  try {
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try {
      const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SAMPLE_STAMP_KEY) as { value: string } | undefined;
      stamped = row?.value === "true";
    } finally {
      db.close();
    }
  } catch {
    stamped = false;
  }
  if (!stamped) refuse("There is already a database there that this script did not build. Nothing was changed.");
}

/** True when `file` is a filled sample (stamped, and not a walk-through). */
function isFilledSample(file: string): boolean {
  if (!existsSync(file)) return false;
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const get = (key: string) => (db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key) as { value: string } | undefined)?.value;
    return get(SAMPLE_STAMP_KEY) === "true" && get(SAMPLE_WALKTHROUGH_KEY) !== "true";
  } finally {
    db.close();
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const base = destination(args.testDir, sampleBuildBase(), !!args.walkthrough);
  const today = localDateIso();
  const DEMO = buildDemo({ endMonth: args.endMonth ?? today.slice(0, 7), through: today, hsa: true });
  const file = dbFile(base);
  assertStampedOrAbsent(file);
  if (args.ifNeeded && isFilledSample(file)) {
    console.log(`The filled sample is already built in ${file}.`);
    return;
  }
  for (const f of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) rmSync(f, { force: true });

  // The app finds its database under LOCALAPPDATA; point it at the sample folder before any
  // module that opens the database is loaded.
  process.env.LOCALAPPDATA = base;
  process.env.FINANCE_NO_AUTOSYNC = "1";
  const { openRepo } = await import("../server/db/openDb.js");
  const { setIncomeSettings } = await import("../server/services/salarySettingsService.js");
  const { setHousehold, setIncludePartnerAccounts, setCharityPotStored, setTaxProfile, setSetupStep, markSetupFinished } = await import("../server/services/settingsService.js");
  const { SETUP_STEPS } = await import("../src/domain/setup-progress.js");

  const repo = openRepo();
  // First, so a build that stops part-way can still be rebuilt over.
  repo.setSetting(SAMPLE_STAMP_KEY, "true");
  // A fresh mark per build, so a page still open on an earlier build can tell (src/ui/lib/heartbeat.ts).
  repo.setSetting(SAMPLE_BUILD_KEY, randomUUID());

  // The interview's answers: the household, the salary, the tax profile and the charity pot.
  const writeAnswers = () => {
    setHousehold(householdOf(DEMO.people));
    setIncludePartnerAccounts(true);
    // Settings, Salary: the salary, pay schedule and benefits.
    setIncomeSettings({
      currentSalary: DEMO.salary.current,
      additionalSalary: null,
      paySchedule: DEMO.salary.paySchedule,
      benefits: DEMO.salary.benefits,
    });
    // The tax profile: filing status and children, as the interview's tax step saves them.
    setTaxProfile({ filingStatus: DEMO.salary.filingStatus, children: DEMO.salary.children });
    // The charity pot: its name, kind, whose pay counts, and a percent pot's rate.
    const pot = DEMO.pot;
    setCharityPotStored({
      on: pot.on, name: pot.name, kind: pot.kind,
      fixedCents: pot.kind === "percent" ? null : pot.amount, fixedFrom: pot.kind === "percent" ? null : DEMO.plan.startDate.slice(0, 7),
      counts: { me: true, partner: true, joint: true },
      rateBps: pot.kind === "percent" ? Math.round(pot.amount * 100) : null,
    });
  };

  if (args.walkthrough) {
    // The setup walk-through: the answers are in place and every step is still to do, so the app
    // opens on the interview. The bank data arrives later, from the bank step's sample bank button.
    repo.setSetting(SAMPLE_WALKTHROUGH_KEY, "true");
    writeAnswers();
    // The holidays step's one setting: the US national holidays switched on.
    const { holidayService } = await import("../server/services/holidayService.js");
    holidayService().setUsNational(true);
    console.log(`Sample walk-through built in ${file}: the setup interview's answers, no accounts or transactions yet.`);
    return;
  }

  // Accounts with their flags, transactions, category mappings and month-end balances.
  loadSampleBank(repo, DEMO);
  writeAnswers();
  // Every interview step done, so the sample opens on its figures, never on the first-run interview.
  for (const step of SETUP_STEPS) setSetupStep(step, "done");
  markSetupFinished("2026-01-01T00:00:00.000Z");

  // The HSA, when the build has one: its settings and its account in one save, then the year's limit.
  if (DEMO.hsa) {
    const { saveHealthPot, setHealthLimit } = await import("../server/services/potService.js");
    const { on, name, startMonth, categories, accountId, limitCents } = DEMO.hsa;
    saveHealthPot({ on, name, startMonth, categories, accountId });
    setHealthLimit(Number(DEMO.plan.startDate.slice(0, 4)), limitCents);
  }

  // The budget year and its every-month lines.
  repo.startPlanWithLines(
    DEMO.plan,
    DEMO.budgetLines.map((l) => ({ line: l.planningCategory, amountCents: l.amountCents, source: l.source ?? "you" })),
    `${DEMO.plan.startDate}T12:00:00.000Z`,
  );

  // The earlier years' budgets, then the yearly bills inside the history, a holiday raise and the US holiday calendar.
  writeSampleHistory(repo, DEMO, DEMO.plan.id);
  await writeYearly(repo, ACCOUNT_IDS.checking, today, { firstMonth: DEMO.firstMonth, endMonth: addMonths(DEMO.firstMonth, DEMO.months - 1) });

  // The what-ifs.
  for (const w of DEMO.whatIfs) {
    repo.createWhatIf(DEMO.plan.id, w.whatIf.scenarioId, w.name, `${DEMO.plan.startDate}T12:00:00.000Z`);
    repo.saveWhatIf(w.whatIf);
  }

  console.log(
    `Sample data built in ${file}: ${repo.getAccounts().length} accounts, ${repo.getTransactions().length} transactions, ` +
      `${repo.getBudgetLines(DEMO.plan.id).length} budget lines.`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
