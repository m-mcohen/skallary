// server/services/starterService.ts -- applies the starter set the household chose. Called only from the filing step; nothing runs it at start-up, so an existing
// database is never touched unless its owner asks.
import { sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import { openRepo } from "../db/openDb.js";
import { setStarterFiling } from "./settingsService.js";
import { getHouseholdFeatures } from "./householdFeaturesService.js";
import { selectStarterFeatures } from "../../src/domain/starter-feature-selection.js";
import {
  STANDARD_CATEGORIES, STARTER_RULES, STARTER_RULE_PRIORITY, starterRuleNote, type StarterRule,
} from "../../src/domain/starter-set.js";
import { packRulesAsStarter, type StarterPack } from "../../src/domain/starter-pack.js";
import { isStarterFiling, type StarterFiling } from "../../src/domain/setup-progress.js";

const key = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

export function starterFeatureContext() {
  const repo = sqliteFinanceRepository();
  const charity = (name: string | null | undefined) => key(name) === "charity";
  const mappings = repo.getCategoryMappings();
  const hasCharity = Object.entries(mappings).some(([from, to]) => charity(from) || charity(to))
    || repo.getCategorizationRules().some((r) => charity(r.toCategory))
    || repo.getTransactionAdjustments().some((a) => charity(a.toCategory))
    || repo.listPlans().some((p) => repo.getBudgetLines(p.id).some((l) => charity(l.planningCategory)) || repo.listBudgetChanges(p.id).some((l) => charity(l.planningCategory)))
    || openRepo().connection().prepare("SELECT 1 FROM transactions WHERE lower(trim(source_category, ' ' || char(9) || char(10) || char(13))) = 'charity' LIMIT 1").get() !== undefined;
  return { charityPot: getHouseholdFeatures().charityPot, hasCharity };
}

/** The starter set a pack stands for: its categories by name and its rules. The standard set when no pack is given. */
function setOf(pack?: StarterPack): { categories: string[]; rules: readonly StarterRule[] } {
  return pack
    ? { categories: pack.categories.map((c) => c.name), rules: packRulesAsStarter(pack) }
    : { categories: STANDARD_CATEGORIES.map((c) => c.name), rules: STARTER_RULES };
}

/** A name another rule skips (Uber Eats inside Uber) runs one step earlier, whenever it was added. */
const priorityOf = (rules: readonly StarterRule[], match: string) =>
  rules.some((r) => r.skips && key(r.skips) === key(match)) ? STARTER_RULE_PRIORITY - 1 : STARTER_RULE_PRIORITY;

/** What applying a starter set would write. Reads the database and changes nothing. */
function planStarterFiling(choice: StarterFiling, ruleIds: string[] | undefined, pack: StarterPack | undefined) {
  if (!isStarterFiling(choice)) throw new Error("Choose the standard rules, the categories only, or a checklist.");
  const candidate = setOf(pack);
  const set = selectStarterFeatures(candidate.categories, candidate.rules, starterFeatureContext());
  let rules: StarterRule[] = choice === "standard-rules" ? [...set.rules] : [];
  if (choice === "checklist") {
    const ids = ruleIds ?? [];
    if (!Array.isArray(ids) || ids.some((id) => !candidate.rules.some((r) => r.id === id))) {
      throw new Error("One of the ticked rules is not a starter rule.");
    }
    rules = set.rules.filter((r) => ids.includes(r.id));
  }

  const repo = sqliteFinanceRepository();
  const mapped = new Set(Object.keys(repo.getCategoryMappings()).map(key));
  const categories: string[] = [];
  for (const name of set.categories) {
    if (mapped.has(key(name))) continue;
    mapped.add(key(name));
    categories.push(name);
  }

  // Packs keep every existing rule, including a hold-back that leaves a merchant unfiled.
  // The original first-run path still replaces its own hold-backs when a store is chosen.
  const existing = repo.getCategorizationRules();
  const holds = existing.filter((r) => r.action === "categorize" && !r.toCategory && (r.note ?? "").startsWith("Starter rule"));
  const covered = new Set(existing.filter((r) => pack || !holds.includes(r)).flatMap((r) => [key(r.memoContains), key(r.payeeContains)]).filter(Boolean));
  const fresh = rules.filter((r) => !covered.has(key(r.match)));
  // A hold-back for a merchant now chosen goes, so the chosen rule files its rows.
  const staleHolds = holds.filter((h) => fresh.some((r) => key(r.match) === key(h.memoContains)));
  const held = new Set(holds.map((h) => key(h.memoContains)));
  const holdBacks = fresh
    .filter((r) => r.skips && !rules.some((o) => key(o.match) === key(r.skips)) && !covered.has(key(r.skips)) && !held.has(key(r.skips)))
    .map((r) => ({
      priority: priorityOf(set.rules, r.skips!),
      memoContains: r.skips!,
      action: "categorize" as const,
      toCategory: null,
      note: `${starterRuleNote(r)} (leaves ${r.skips} unfiled)`,
    }));
  return { set, categories, fresh, staleHolds, holdBacks };
}

/** How many categories and rules applying this way would add. Writes nothing. */
export function previewStarterFiling(
  choice: StarterFiling, ruleIds?: string[], pack?: StarterPack,
): { categoriesAdded: number; rulesAdded: number } {
  const plan = planStarterFiling(choice, ruleIds, pack);
  return { categoriesAdded: plan.categories.length, rulesAdded: plan.fresh.length };
}

/** The choices this household would receive, planned at the same boundary as Apply. */
export function starterPackSelection(pack: StarterPack): StarterPack {
  const { set } = planStarterFiling("standard-rules", undefined, pack);
  return { ...pack, categories: pack.categories.filter((c) => set.categories.includes(c.name)), rules: pack.rules.filter((r) => set.rules.some((kept) => kept.id === r.id)) };
}

/**
 * Adds the standard categories (each a category mapped to itself) and the chosen starter rules;
 * a pack's own categories and rules stand in for the standard ones. Safe to run again: a category
 * whose name already has a mapping, in any case, keeps it; a rule whose merchant already has a
 * rule is not added twice. Saves the choice as `starter_filing`.
 */
export function applyStarterFiling(
  choice: StarterFiling, ruleIds?: string[], pack?: StarterPack,
): { categoriesAdded: number; rulesAdded: number } {
  const { set, categories, fresh, staleHolds, holdBacks } = planStarterFiling(choice, ruleIds, pack);
  const repo = sqliteFinanceRepository();
  for (const name of categories) repo.setCategoryMapping(name, name);
  for (const h of staleHolds) repo.deleteCategorizationRule(h.id);
  if (holdBacks.length) repo.addCategorizationRules(holdBacks);
  const rulesAdded = fresh.length === 0 ? 0 : repo.addCategorizationRules(fresh.map((r) => ({
    priority: priorityOf(set.rules, r.match),
    memoContains: r.match,
    action: "categorize" as const,
    toCategory: r.planningCategory,
    note: starterRuleNote(r),
  })));

  setStarterFiling(choice);
  return { categoriesAdded: categories.length, rulesAdded };
}
