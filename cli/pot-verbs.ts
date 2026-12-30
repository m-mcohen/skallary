// cli/pot-verbs.ts -- skl hsa: the health savings account (HSA) under Settings, Salary, through the
// same routes the screen calls (server/api/potRoutes.ts). Kept apart from app-verbs.ts, which hands
// this file its own helpers, so the two files do not import each other. The confirmation and the
// ledger's lines are the screen's own words (src/domain/pots/health-words.ts). Every change takes
// --dry-run, which reads what it needs and sends no change.
import type { AppContext } from "./app-verbs.js";
import { Refused } from "./sample-mode.js";
import type { VerbTools } from "./layout-verbs.js";
import { displayAccountName } from "../src/domain/account-display.js";
import { formatCents, parseDollarsToCents } from "../src/domain/money.js";
import { DEFAULT_HEALTH_CATEGORIES, DEFAULT_HEALTH_POT_NAME, type HealthLedger, type HealthPot, type YearLimit } from "../src/domain/pots/health-pot.js";
import { healthLedgerWords, switchOnSentences } from "../src/domain/pots/health-words.js";
import { formatPeriodLabel } from "../src/domain/period.js";
import type { Account } from "../src/domain/types.js";

export const POT_USAGE = `HSA
skl hsa show
skl hsa on --account "<account name part>" [--start YYYY-MM]
skl hsa off
skl hsa forget --account "<account name part>"
skl hsa limit <dollars> [--year YYYY]
skl hsa categories "<line>" ["<line>" ...]
skl hsa mark <transaction id> --not|--clear
The health savings account (HSA) under Settings, Salary: its account, yearly limit and ledger.
Categories are the budget lines that count as medical spending. Mark --not leaves one row out.`;

export interface PotVerbTools extends VerbTools {
  accountsByName(ctx: AppContext, part: string | undefined, among: Set<string> | null, toPick?: string): Promise<Account>;
}

interface HealthPotState {
  pot: HealthPot | null;
  accountId: string | null;
  accountProblem: string | null;
  earlierAccountIds: string[];
  limits: YearLimit[];
}

/** Options that take no value. Every other --option takes the word after it. */
const BARE = ["--dry-run", "--json", "--not", "--clear"];

function words(argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      if (!BARE.includes(argv[i])) i++;
      continue;
    }
    out.push(argv[i]);
  }
  return out;
}

/** An amount in dollars, zero or more, such as 4000 or 4,150.50. */
function limitCents(word: string | undefined): number {
  try {
    if (word === undefined) throw new Error("missing");
    const cents = parseDollarsToCents(word);
    if (cents < 0) throw new Error("negative");
    return cents;
  } catch {
    throw new Refused(word === undefined ? "Give the limit in dollars, such as skl hsa limit 4000." : `"${word}" is not an amount in dollars, such as 4000.`);
  }
}

export async function runPotVerb(argv: string[], ctx: AppContext, today: string, tools: PotVerbTools): Promise<boolean> {
  const [cmd, sub, ...rest] = words(argv);
  if (cmd !== "hsa") return false;
  const state = () => tools.call<HealthPotState>(ctx, "GET", "/pots/hsa");
  const accountNames = async () => {
    const accounts = await tools.call<Account[]>(ctx, "GET", "/accounts/manage");
    return (id: string) => displayAccountName(accounts.find((a) => a.id === id)?.name ?? id);
  };
  const storedPot = async (): Promise<HealthPot> => {
    const s = await state();
    if (!s.pot) throw new Refused('The HSA is not set up yet. Switch it on with skl hsa on --account "<account name part>".');
    return s.pot;
  };

  if (sub === "show" || sub === undefined) {
    const s = await state();
    const ledger = s.pot?.on ? await tools.call<HealthLedger | null>(ctx, "GET", `/pots/hsa/ledger?today=${encodeURIComponent(today)}`) : null;
    if (argv.includes("--json")) {
      tools.json(ctx, { ...s, ledger });
      return true;
    }
    if (!s.pot?.on) {
      ctx.out("The HSA is off.");
      if (s.pot) ctx.out("Its limits and marks are kept. Switch it on again with skl hsa on.");
      return true;
    }
    const nameOf = await accountNames();
    ctx.out(`${s.pot.name} is on.`);
    ctx.out(`The HSA's account: ${s.accountId ? nameOf(s.accountId) : "none chosen yet"}`);
    if (s.accountProblem) ctx.out(s.accountProblem);
    if (s.earlierAccountIds.length) ctx.out(`Earlier HSA accounts still counted: ${s.earlierAccountIds.map(nameOf).join(", ")}.`);
    ctx.out(`Count medical spending from: ${formatPeriodLabel(s.pot.startMonth)}`);
    ctx.out(`What counts as medical spending: ${s.pot.categories.join(", ")}`);
    if (ledger) {
      const w = healthLedgerWords(ledger, today);
      ctx.out("");
      if (w.over) ctx.out(w.over);
      if (w.noLimit) ctx.out(w.noLimit);
      if (ledger.limitCarriedFrom !== null && ledger.limitCents !== null && !ledger.limitConfirmed) {
        ctx.out(`Using last year's limit of ${formatCents(ledger.limitCents)}. Confirm it or type this year's with skl hsa limit.`);
      }
      const width = Math.max(...w.lines.map(([k]) => k.length)) + 2;
      for (const [k, v] of w.lines) ctx.out(`${k.padEnd(width)}${v}`);
    }
    return true;
  }

  if (sub === "on") {
    const start = tools.flag(argv, "--start") ?? today.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)) throw new Refused("--start takes a month as YYYY-MM, such as 2026-03.");
    const part = tools.flag(argv, "--account");
    if (!part) throw new Refused('Name the HSA\'s account: skl hsa on --account "<account name part>".');
    const account = await tools.accountsByName(ctx, part, null, "Type more of the account's name to pick one.");
    const [s, charity] = await Promise.all([
      state(),
      tools.call<{ on?: boolean; name?: string; kind?: string } | null>(ctx, "GET", "/settings/charity-pot").catch(() => null),
    ]);
    const shareOfPay = charity?.on && charity.kind === "percent" ? charity.name ?? null : null;
    const pot: HealthPot = {
      on: true,
      name: s.pot?.name ?? DEFAULT_HEALTH_POT_NAME,
      startMonth: tools.flag(argv, "--start") ?? s.pot?.startMonth ?? start,
      categories: s.pot?.categories ?? [...DEFAULT_HEALTH_CATEGORIES],
    };
    await tools.call(ctx, "PUT", "/pots/hsa", { ...pot, accountId: account.id });
    const name = displayAccountName(account.name);
    const nameOf = s.accountId && s.accountId !== account.id ? await accountNames() : null;
    const earlier = nameOf && s.accountId ? ` ${nameOf(s.accountId)} still counts as an earlier HSA account.` : "";
    tools.done(ctx, `The HSA is on, with ${name} as its account. ${switchOnSentences(name, shareOfPay).join(" ")}${earlier}`);
    return true;
  }

  if (sub === "off") {
    const s = await state();
    if (!s.pot?.on) {
      ctx.out("The HSA is off already. Nothing was changed.");
      return true;
    }
    await tools.call(ctx, "PUT", "/pots/hsa", { ...s.pot, on: false });
    tools.done(ctx, "The HSA is off. Its limits and marks are kept.");
    return true;
  }

  if (sub === "forget") {
    const part = tools.flag(argv, "--account");
    if (!part) throw new Refused('Name the earlier account: skl hsa forget --account "<account name part>".');
    const account = await tools.accountsByName(ctx, part, null, "Type more of the account's name to pick one.");
    if (ctx.dryRun) {
      // Read first, so a dry run refuses what the app would refuse.
      const s = await state();
      if (s.accountId === account.id) throw new Refused("This is the HSA's account now. Choose another account first.");
      if (!s.earlierAccountIds.includes(account.id)) throw new Refused("Unknown account.");
    }
    await tools.call(ctx, "DELETE", `/pots/hsa/accounts/${encodeURIComponent(account.id)}`);
    tools.done(ctx, `${displayAccountName(account.name)} no longer counts in the HSA. Its deposits and paybacks are left out.`);
    return true;
  }

  if (sub === "limit") {
    const cents = limitCents(rest[0]);
    const yearWord = tools.flag(argv, "--year") ?? today.slice(0, 4);
    if (!/^\d{4}$/.test(yearWord)) throw new Refused("--year takes a year, such as 2026.");
    await tools.call(ctx, "PUT", `/pots/hsa/limits/${yearWord}`, { limitCents: cents });
    tools.done(ctx, `Your HSA limit for ${yearWord} is ${formatCents(cents)}.`);
    return true;
  }

  if (sub === "categories") {
    const lines = rest.map((w) => w.trim()).filter(Boolean);
    if (lines.length === 0) throw new Refused('Name at least one budget line that counts as medical spending, such as skl hsa categories "Medical".');
    const pot = await storedPot();
    await tools.call(ctx, "PUT", "/pots/hsa", { ...pot, categories: lines });
    tools.done(ctx, `What counts as medical spending for the HSA: ${lines.join(", ")}.`);
    return true;
  }

  if (sub === "mark") {
    const id = rest[0];
    const not = argv.includes("--not");
    const clear = argv.includes("--clear");
    if (!id || not === clear) throw new Refused("Give the transaction id and one of --not or --clear, such as skl hsa mark <transaction id> --not.");
    if (not) {
      await tools.call(ctx, "PUT", `/pots/hsa/marks/${encodeURIComponent(id)}`, { kind: "not_hsa" });
      tools.done(ctx, "That row no longer counts toward the HSA. It still counts wherever else it counted.");
    } else {
      await tools.call(ctx, "DELETE", `/pots/hsa/marks/${encodeURIComponent(id)}`);
      tools.done(ctx, "That row counts toward the HSA again.");
    }
    return true;
  }

  throw new Refused(`skl hsa has no command "${sub}". Run skl help to see the HSA's commands.`);
}
