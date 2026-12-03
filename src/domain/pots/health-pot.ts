// src/domain/pots/health-pot.ts -- the HSA, the second kind of set-aside pot.
//
// Money goes into the HSA (from pay or from the person's own account), and comes out as a payback
// to the person or as a payment made straight from it. Medical spending on the person's cards is
// what a payback repays. The ledger shows the year's deposits against a limit the person types,
// and medical spending not yet paid back, as one running total from a start month.
//
// THE DECISION IS MADE HERE AND NOWHERE ELSE. healthRoleOf decides what a row is to the HSA,
// medical spending included; applyHealthPot writes the answer on the row as `healthRole` and
// touches no other field. classify reads the role first (src/domain/dedup.ts); the ledger, the row
// switch and the screens read `healthRole` and never work it out again.
//
// Which accounts are the HSA's is decided once, by healthAccountIds, from the accounts as stored.
// With the HSA off, or no account chosen, the input is NO_HEALTH_POT and no row gets a role, so no
// figure changes. Pure; shared by the server and the screens.
import { classify, isTransferCategory } from "../dedup";
import { isInvestmentIncomeCategory, washedIds } from "../savings";
import { MAASER_CATEGORY } from "../maaser-pot";
import { flaggedIds, type SetAsidePot } from "./set-aside";
import type { Account, NormalizedTxn } from "../types";
import type { HealthRole } from "./health-role";

export { type HealthRole, healthKindOf, isHealthTransferRole, rowCountsNowhere } from "./health-role";

export const HEALTH_POT_ID = "hsa";
export const HEALTH_POT_KIND = "health";
export const DEFAULT_HEALTH_POT_NAME = "HSA";
export const DEFAULT_HEALTH_CATEGORIES: readonly string[] = ["Medical", "Dental"];

/**
 * What the prepare functions need to read the HSA. `accountIds` is every account that reads as the
 * HSA's (current and earlier); `mapping` is the real category mapping; `medicalCategories` is the
 * planning categories ticked as medical spending; `charityAccountIds` is every account that carries
 * the stored charity flag, whether the charity pot is on or off; `uncountedAccountIds` is the
 * accounts that do not count toward spending.
 */
export interface HealthInput {
  readonly accountIds: ReadonlySet<string>;
  readonly mapping: Record<string, string>;
  readonly medicalCategories: readonly string[];
  readonly charityAccountIds: ReadonlySet<string>;
  readonly uncountedAccountIds: ReadonlySet<string>;
}

/** The explicit "no HSA" value. Tests use it; production callers never name it. */
export const NO_HEALTH_POT: HealthInput = Object.freeze({
  accountIds: new Set<string>(),
  mapping: Object.freeze({}) as Record<string, string>,
  medicalCategories: Object.freeze([]) as readonly string[],
  charityAccountIds: new Set<string>(),
  uncountedAccountIds: new Set<string>(),
});

/**
 * What a prepare function tells the pass about the HSA's own rows. `filedCategories`: each HSA row's
 * category before the person's corrections. `washed`: the HSA rows that are a wash when read with the
 * real mapping and that no recategorize correction has since changed.
 */
export interface HealthFacts { readonly filedCategories: ReadonlyMap<string, string | null>; readonly washed: ReadonlySet<string> }

/**
 * Builds the facts, once per prepare call. `beforeCorrections` is what the saving rule returned (the
 * rows about to be handed to applyAdjustments); `corrected` is what applyAdjustments returned. Reads
 * only rows on an HSA account, and decides nothing: it reports two facts for healthRoleOf.
 */
export function healthFactsFor(beforeCorrections: NormalizedTxn[], corrected: NormalizedTxn[], health: HealthInput): HealthFacts {
  const mine = beforeCorrections.filter((t) => health.accountIds.has(t.accountId));
  const filedCategories = new Map<string, string | null>(mine.map((t) => [t.sourceTransactionId, t.sourceCategory]));
  // The app's own wash rule, over the HSA's rows alone, with the real mapping. It pairs rows inside
  // one account, so leaving the other accounts out cannot change which HSA rows pair.
  const washed = washedIds(mine, health.mapping);
  // A recategorize correction un-washes a row (adjustments.ts); the person's word is last. An
  // untouched row comes back as the same object; a row marked as a transfer as a new object with
  // transferByCorrection true; a recategorized one with it false. An excluded row is not there.
  const before = new Map(mine.map((t) => [t.sourceTransactionId, t]));
  for (const t of corrected) {
    const was = before.get(t.sourceTransactionId);
    if (was && was !== t && t.transferByCorrection !== true) washed.delete(t.sourceTransactionId);
  }
  return { filedCategories, washed };
}

/**
 * Which stored accounts read as the HSA's. `storedAccounts` carry their stored flags (never a list
 * that has been through withPotAccount). Empty unless `on`. An account stored as the charity pot's
 * (whether that pot is on or off), a savings destination, or an id not among the accounts never reads
 * as the HSA's; `current` is the stored current id if it survived, else null.
 */
export function healthAccountIds(
  storedAccounts: Account[], on: boolean, stored: { accountId: string; current: boolean }[],
): { all: Set<string>; current: string | null } {
  if (!on) return { all: new Set(), current: null };
  const byId = new Map(storedAccounts.map((a) => [a.id, a]));
  const all = new Set<string>();
  let current: string | null = null;
  for (const s of stored) {
    const a = byId.get(s.accountId);
    if (!a || a.maaserPot === true || a.savingsDestination) continue;
    all.add(a.id);
    if (s.current) current = a.id;
  }
  return { all, current };
}

/**
 * The one way a HealthInput is made from stored data. `storedAccounts` carry their stored flags with
 * `includeInSpend` already made effective (withEffectiveInclude). NO_HEALTH_POT itself when the pot
 * is missing, off, or no account survives healthAccountIds.
 */
export function healthInputFrom(
  storedAccounts: Account[], pot: { on: boolean; categories: readonly string[] } | null,
  stored: { accountId: string; current: boolean }[], mapping: Record<string, string>,
): HealthInput {
  if (!pot || !pot.on) return NO_HEALTH_POT;
  const ids = healthAccountIds(storedAccounts, true, stored);
  if (ids.all.size === 0) return NO_HEALTH_POT;
  return {
    accountIds: ids.all,
    mapping,
    medicalCategories: [...pot.categories],
    charityAccountIds: new Set(storedAccounts.filter((a) => a.maaserPot === true).map((a) => a.id)),
    uncountedAccountIds: new Set(storedAccounts.filter((a) => a.includeInSpend === false).map((a) => a.id)),
  };
}

/**
 * For a screen: the same input, read from the stamps the server put on the accounts it sent. It
 * never reads maaserPot, which the server clears for display while the charity pot is off; the stamp
 * is how a screen sees the stored flag. NO_HEALTH_POT itself when no account carries the HSA stamp.
 */
export function healthInputOf(accounts: Account[], mapping: Record<string, string>): HealthInput {
  const mine = accounts.filter((a) => a.healthPot === true);
  if (mine.length === 0) return NO_HEALTH_POT;
  return {
    accountIds: new Set(mine.map((a) => a.id)),
    mapping,
    medicalCategories: [...(mine.find((a) => a.healthPotCategories)?.healthPotCategories ?? [])],
    charityAccountIds: new Set(accounts.filter((a) => a.healthPotCharityAccount === true).map((a) => a.id)),
    uncountedAccountIds: new Set(accounts.filter((a) => a.includeInSpend === false).map((a) => a.id)),
  };
}

/**
 * Stamps the HSA's accounts (and the accounts that carry the stored charity flag) so a screen can
 * build the same input. Every other account is returned as the same object; with no HSA account the
 * very array passed in comes back and nothing is stamped. Never touches maaserPot.
 */
export function stampHealthAccounts(
  accounts: Account[], ids: { all: Set<string>; current: string | null },
  medicalCategories: readonly string[], charityAccountIds: ReadonlySet<string>,
): Account[] {
  if (ids.all.size === 0) return accounts;
  return accounts.map((a) => {
    const isHealth = ids.all.has(a.id);
    const isCharity = charityAccountIds.has(a.id);
    if (!isHealth && !isCharity) return a;
    const out: Account = { ...a };
    if (isHealth) {
      out.healthPot = true;
      out.healthPotCategories = [...medicalCategories];
      if (ids.current === a.id) out.healthPotCurrent = true;
    }
    if (isCharity) out.healthPotCharityAccount = true;
    return out;
  });
}

/** The HSA's account in use now (stamped current and not archived), else null. */
export const healthPotAccount = (accounts: Account[]): Account | null =>
  accounts.find((a) => a.healthPotCurrent === true && !a.archived) ?? null;

/** Why this stored account cannot be the HSA's, in plain words; null when it can. */
export function healthFlagProblem(storedAccount: Account): string | null {
  if (storedAccount.maaserPot === true) return "This account is the charity pot's account. An account can be one or the other.";
  if (storedAccount.savingsDestination) return "This account is a savings destination. Clear that under Settings, Accounts before making it the HSA.";
  if (storedAccount.archived) return "This account is archived.";
  return null;
}

const isInterestName = (name: string | null | undefined, mapping: Record<string, string>): boolean =>
  !!name && (isInvestmentIncomeCategory(name) || isInvestmentIncomeCategory(mapping[name] ?? name));

/**
 * THE decision: what a row is to the HSA. Nothing else in the app decides it. Reads only the row,
 * `health` and `known`: `filedCategory` is the row's category before the person's corrections;
 * `washed` is whether the HSA's own wash set holds the row (left out, the row's own flag is read).
 * Never a mark. The tests run in order and the first that fits is the answer.
 */
export function healthRoleOf(t: NormalizedTxn, health: HealthInput, known?: { filedCategory?: string | null; washed?: boolean }): HealthRole | null {
  if (health.accountIds.size === 0) return null;
  if (t.amountCents === 0) return null;
  const partner = t.transferPartnerAccountId ?? null;

  if (health.accountIds.has(t.accountId)) {
    const washed = known && known.washed !== undefined ? known.washed : t.isWash === true;
    if (washed) return "washed";
    // Money moved from an earlier HSA account to the current one: neither a deposit nor a payback.
    if (partner !== null && health.accountIds.has(partner)) return "internal";
    if (t.amountCents > 0) {
      // Interest or dividends, read on the present category and on the category as filed, each as
      // it stands and as mapped. Once filed as interest, no correction turns it into a deposit.
      if (isInterestName(t.sourceCategory, health.mapping) || isInterestName(known?.filedCategory, health.mapping)) return "earnings";
      return "deposit";
    }
    // Money moving to the person. No classify, no saving bucket, no saving category.
    const planning = t.sourceCategory ? (health.mapping[t.sourceCategory] ?? t.sourceCategory) : "";
    if (partner !== null || t.isTransfer || t.transferByCorrection || isTransferCategory(planning)) return "payback";
    return "paidStraight";
  }

  // The charity pot's account (as stored, pot on or off) is the charity pot's alone.
  if (health.charityAccountIds.has(t.accountId)) return null;

  // The other side of a move into or out of the HSA.
  if (partner !== null && health.accountIds.has(partner)) return t.amountCents < 0 ? "depositLeg" : "paybackLeg";

  // Medical spending: on a counted account, an expense on a ticked line that is not the giving line.
  if (health.uncountedAccountIds.has(t.accountId) || health.medicalCategories.length === 0) return null;
  const c = classify(t, health.mapping);
  if (c.kind === "expense" && c.planningCategory !== MAASER_CATEGORY && health.medicalCategories.includes(c.planningCategory)) return "medical";
  return null;
}

/**
 * Writes `healthRole` on every row healthRoleOf gives a role and changes no other field. A row with
 * no role comes back as the same object; with no HSA account the very array passed in comes back.
 */
export function applyHealthPot(transactions: NormalizedTxn[], health: HealthInput, facts?: HealthFacts): NormalizedTxn[] {
  if (health.accountIds.size === 0) return transactions;
  return transactions.map((t) => {
    const known = facts
      ? { filedCategory: facts.filedCategories.get(t.sourceTransactionId), washed: facts.washed.has(t.sourceTransactionId) }
      : undefined;
    const role = healthRoleOf(t, health, known);
    return role ? { ...t, healthRole: role } : t;
  });
}

export interface HealthPot { on: boolean; name: string; startMonth: string /* YYYY-MM */; categories: string[] }

const MAX_NAME = 40;

/** The HSA's settings from untrusted input, or a plain message saying what is wrong. */
export function cleanHealthPot(raw: unknown): HealthPot | string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "The HSA is either on or off.";
  const { on, name, startMonth, categories } = raw as Record<string, unknown>;
  if (typeof on !== "boolean") return "The HSA is either on or off.";
  if (typeof name !== "string" || name.trim() === "") return "Give the HSA a name.";
  if (name.trim().length > MAX_NAME) return "The HSA's name is at most 40 characters.";
  if (typeof startMonth !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth)) return "The start month reads like 2026-03.";
  if (!Array.isArray(categories) || categories.length === 0 || !categories.every((c) => typeof c === "string" && c.trim() !== "")) {
    return "Tick at least one category that counts as medical spending.";
  }
  const cleaned = [...new Set((categories as string[]).map((c) => c.trim()))];
  if (cleaned.includes(MAASER_CATEGORY)) return "Charity is your giving category. It cannot also count as medical spending.";
  return { on, name: name.trim(), startMonth, categories: cleaned };
}

export interface YearLimit { year: number; limitCents: number; confirmed: boolean }

/** A typed limit from untrusted input, or a plain message. A cleaned limit is confirmed. */
export function cleanYearLimit(year: unknown, limitCents: unknown): YearLimit | string {
  if (typeof year !== "number" || !Number.isInteger(year) || year < 2000 || year > 2100) return "The year reads like 2026.";
  if (typeof limitCents !== "number" || !Number.isInteger(limitCents) || limitCents < 0) return "Type the limit in dollars and cents, zero or more.";
  return { year, limitCents, confirmed: true };
}

/** This year's limit: the one typed for `year`; else the latest earlier year's, unconfirmed; else null. */
export function limitFor(limits: YearLimit[], year: number): { limitCents: number; confirmed: boolean; carriedFrom: number | null } | null {
  const exact = limits.find((l) => l.year === year);
  if (exact) return { limitCents: exact.limitCents, confirmed: exact.confirmed, carriedFrom: null };
  const earlier = limits.filter((l) => l.year < year).sort((a, b) => b.year - a.year)[0];
  return earlier ? { limitCents: earlier.limitCents, confirmed: false, carriedFrom: earlier.year } : null;
}

export type HealthMarkKind = "not_hsa";
export interface HealthMark { sourceTransactionId: string; kind: HealthMarkKind; updatedAt: string }

/** A mark from untrusted input, or a plain message. */
export function cleanHealthMark(id: unknown, raw: unknown): Omit<HealthMark, "updatedAt"> | string {
  if (typeof id !== "string" || !id.trim()) return "Unknown transaction.";
  if (raw === null || typeof raw !== "object" || (raw as { kind?: unknown }).kind !== "not_hsa") return "Unknown mark.";
  return { sourceTransactionId: id.trim(), kind: "not_hsa" };
}

export type HealthFigure = "deposit" | "medical" | "paidBack" | "paidStraight";

/** What a PREPARED row counts as in the ledger, whatever its mark. Reads `healthRole` and nothing else. */
export function healthLedgerRoleOf(t: NormalizedTxn): HealthFigure | null {
  switch (t.healthRole) {
    case "deposit": return "deposit";
    case "payback": return "paidBack";
    case "paidStraight": return "paidStraight";
    case "medical": return "medical";
    default: return null;
  }
}

/** True for the two a person can leave out: a deposit and medical spending. */
export function healthRoleTakesMark(role: HealthFigure | null): boolean {
  return role === "deposit" || role === "medical";
}

/** healthLedgerRoleOf, or null when the row is marked "not for the HSA" and its role takes a mark. */
export function healthFigureOf(t: NormalizedTxn, mark?: HealthMark): HealthFigure | null {
  const role = healthLedgerRoleOf(t);
  if (mark && mark.kind === "not_hsa" && healthRoleTakesMark(role)) return null;
  return role;
}

export interface HealthLedger {
  year: number;
  /** Into the HSA, January 1 of `year` to `today`. */
  depositsCents: number;
  limitCents: number | null; limitConfirmed: boolean; limitCarriedFrom: number | null;
  /** max(0, limit - deposits); null with no limit. */
  roomCents: number | null;
  /** max(0, deposits - limit); null with no limit. */
  overCents: number | null;
  /** `${startMonth}-01`. */
  since: string;
  /** Counted medical spending since `since`; a refund lowers it. */
  medicalCents: number;
  /** Paybacks out of the HSA since `since`. */
  paidBackCents: number;
  /** Paid from the HSA itself since `since`; never in the total. */
  paidStraightCents: number;
  /** Medical less paid back, signed, carried across years. */
  notYetPaidBackCents: number;
  /** The HSA's account in use now; null when none is picked. */
  account: { id: string; name: string } | null;
  /** That account's balance from the bank; null with no account or no balance. */
  balanceCents: number | null;
  balanceDate: string | null;
}

/**
 * The ledger. `prepared` must be rows that went through a prepare function with the HSA's input; the
 * ledger reads their roles and takes no input of its own, so the two cannot differ. Rows on every HSA
 * account count, earlier and archived ones included. Null when the pot is off.
 */
export function healthLedger(input: { prepared: NormalizedTxn[]; accounts: Account[]; pot: HealthPot; limits: YearLimit[]; marks: HealthMark[]; today: string }): HealthLedger | null {
  const { prepared, accounts, pot, limits, marks, today } = input;
  if (!pot.on) return null;
  const year = Number(today.slice(0, 4));
  const yearStart = `${year}-01-01`;
  const since = `${pot.startMonth}-01`;
  const byId = new Map(marks.map((m) => [m.sourceTransactionId, m]));
  let depositsCents = 0, medicalCents = 0, paidBackCents = 0, paidStraightCents = 0;
  for (const t of prepared) {
    const figure = healthFigureOf(t, byId.get(t.sourceTransactionId));
    if (figure === null) continue;
    const day = t.date.slice(0, 10);
    if (day > today) continue;
    if (figure === "deposit") {
      if (day >= yearStart) depositsCents += t.amountCents;
      continue;
    }
    if (day < since) continue;
    if (figure === "medical") medicalCents += -t.amountCents;
    else if (figure === "paidBack") paidBackCents += -t.amountCents;
    else paidStraightCents += -t.amountCents;
  }
  const limit = limitFor(limits, year);
  const account = healthPotAccount(accounts);
  return {
    year,
    depositsCents,
    limitCents: limit?.limitCents ?? null,
    limitConfirmed: limit?.confirmed ?? false,
    limitCarriedFrom: limit?.carriedFrom ?? null,
    roomCents: limit ? Math.max(0, limit.limitCents - depositsCents) : null,
    overCents: limit ? Math.max(0, depositsCents - limit.limitCents) : null,
    since,
    medicalCents,
    paidBackCents,
    paidStraightCents,
    notYetPaidBackCents: medicalCents - paidBackCents,
    account: account ? { id: account.id, name: account.name } : null,
    balanceCents: account ? (account.balanceCents ?? null) : null,
    balanceDate: account ? (account.balanceDate ?? null) : null,
  };
}

/** The HSA as a set-aside pot: deposits are not income (they left the paycheck as a benefit), and it aims at a yearly cap. */
export function healthSetAsidePot(pot: HealthPot, accounts: Account[], limitCents: number | null): SetAsidePot {
  return {
    kind: HEALTH_POT_KIND, name: pot.name, on: pot.on,
    accountIds: flaggedIds(accounts, (a) => a.healthPot === true), account: healthPotAccount(accounts), floorCents: 0,
    depositsAreIncome: false,
    target: { type: "cap", capCents: limitCents },
  };
}
