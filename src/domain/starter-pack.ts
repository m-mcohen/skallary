// src/domain/starter-pack.ts -- what a starter pack is, and the checks a pack file must pass.
// A pack is a named set of categories, groups for the Lifestyle section, and store rules. It is
// applied as name-to-name mappings, so it can only declare what the app's figures read by name:
// they decide income and saving from a category's name alone. Pure code: no files, no database.
import { isIncomeCategory } from "./dedup";
import { STARTER_LIFESTYLE_GROUPS, type LifestyleGroup } from "./lifestyle-groups";
import { STANDARD_CATEGORIES, STARTER_RULES, type StarterRule } from "./starter-set";

export interface PackCategory { name: string; side: "income" | "spending" | "saving" }
export interface PackGroup { name: string; categories: string[] }
export interface PackRule { id: string; name: string; match: string; category: string; skips?: string }
export interface StarterPack {
  format: 1;
  id: string;
  name: string;
  description: string;
  categories: PackCategory[];
  groups: PackGroup[];
  rules: PackRule[];
}

export const STANDARD_PACK_ID = "standard-us-household";

/** What applying a pack adds, by name: new categories, and new store rules with the category each files under. */
export interface PackAdditions {
  categories: string[];
  rules: { name: string; category: string }[];
  /** Names a rule would leave unfiled, so a store's rule does not file them (Uber Eats inside Uber). */
  unfiled: { name: string; store: string }[];
}

/** The additions from the planned categories and rules: one entry per store and category (alternate spellings share one). */
export function packAdditions(
  categories: readonly string[],
  rules: readonly Pick<StarterRule, "name" | "planningCategory">[],
  unfiled: readonly { name: string; store: string }[] = [],
): PackAdditions {
  const seen = new Set<string>();
  const named: PackAdditions["rules"] = [];
  for (const r of rules) {
    const key = JSON.stringify([r.name, r.planningCategory]);
    if (seen.has(key)) continue;
    seen.add(key);
    named.push({ name: r.name, category: r.planningCategory });
  }
  return { categories: [...categories], rules: named, unfiled: unfiled.map((u) => ({ ...u })) };
}

const listed = (names: string[]): string =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * What a pack adds, in plain sentences: a preview (`done` false) says what it would add, an apply
 * what it added. The skl command and Settings, Starter packs both use these words.
 */
export function packAdditionWords(a: PackAdditions, done: boolean): string[] {
  const add = done ? "Added" : "It would add";
  const n = a.categories.length;
  const m = a.rules.length;
  return [
    n === 0
      ? "No new categories: you already have every category in this pack."
      : `${add} ${n} ${n === 1 ? "category" : "categories"}: ${listed(a.categories)}.`,
    m === 0
      ? "No new rules for filing purchases."
      : `${add} ${m} ${m === 1 ? "rule that files" : "rules that file"} purchases for you: ${listed(a.rules.map((r) => `${r.name} under ${r.category}`))}.`,
    ...a.unfiled.map((u) => `${done ? "Also added" : "It would also add"} a rule that leaves ${u.name} unfiled, so the ${u.store} rule does not file it.`),
  ];
}

/** The words for a preview or apply answer; an older app gives only counts, and the counts are said instead. */
export function packOutcomeWords(o: { categoriesAdded: number; rulesAdded: number } & Partial<PackAdditions>, done: boolean): string[] {
  if (o.categories && o.rules) return packAdditionWords({ categories: o.categories, rules: o.rules, unfiled: o.unfiled ?? [] }, done);
  const n = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many}`;
  return [`${done ? "Added" : "This would add"} ${n(o.categoriesAdded, "category", "categories")} and ${n(o.rulesAdded, "rule", "rules")}.`];
}

/**
 * The note about the pack's lifestyle groups (the headings What if gathers spending lines under):
 * null when the pack uses the standard ones. A preview says what would happen, an apply what did.
 */
export function packGroupsNote(groups: "saved" | "kept" | "standard", done: boolean): string | null {
  if (groups === "standard") return null;
  if (groups === "kept") {
    return done
      ? "You have your own lifestyle groups, so they were kept and the pack's groups were not used."
      : "You have your own lifestyle groups, so they would be kept and the pack's groups would not be used.";
  }
  return done
    ? "Your lifestyle groups, the headings What if gathers spending lines under, are now the pack's groups. No amounts changed."
    : "It would also make the pack's groups your lifestyle groups, the headings What if gathers spending lines under. No amounts would change.";
}
/** Where a pack's additions show up afterwards, said in the apply confirmation and in Help. */
export const PACK_WHERE_TO_FIND = "New store rules are listed under Settings, Bank connection, and a new category shows in Settings, Mappings once a purchase is filed under it.";

export const MAX_PACK_BYTES = 262144;
export const PACK_INCOME_NAMES: readonly string[] = ["Paychecks", "Interest", "Dividends", "Other Income"];
export const PACK_SAVING_NAMES: readonly string[] = ["Investing", "Retirement"];
/** Names the figures read, and the side each must have. */
export const LOCKED_SIDES: Readonly<Record<string, PackCategory["side"]>> = {
  Paychecks: "income", Interest: "income", Dividends: "income", Charity: "spending", Investing: "saving", Retirement: "saving",
};

/** A pack id: lower case letters, digits and hyphens. Also what keeps a request from naming a path. */
export const PACK_ID_PATTERN = /^[a-z0-9-]{1,40}$/;

const MAX_CATEGORIES = 200;
const MAX_GROUPS = 30;
const MAX_RULES = 500;
const MAX_GROUP_NAME = 40; // the longest group name the saved groups allow
const MAX_CATEGORY_NAME = 60;
const MIN_MATCH = 2;

const key = (s: string) => s.trim().toLowerCase();
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const SIDES = ["income", "spending", "saving"] as const;
const isSide = (v: unknown): v is PackCategory["side"] => SIDES.includes(v as never);

/** Checks a pack read from a file. Returns the cleaned pack, or one plain message naming the first problem. */
export function cleanStarterPack(raw: unknown): StarterPack | string {
  if (!isObject(raw)) return "The file is not a starter pack.";
  if (raw.format !== 1) return 'A pack needs "format": 1.';
  const { id, name, description } = raw;
  if (typeof id !== "string" || !PACK_ID_PATTERN.test(id)) return "A pack's id uses only lower case letters, digits and hyphens, up to 40 characters.";
  if (typeof name !== "string" || name.trim() === "" || name.trim().length > 60) return "A pack's name is 1 to 60 characters.";
  if (typeof description !== "string" || description.trim() === "" || description.trim().length > 140) return "A pack's description is 1 to 140 characters.";

  if (!Array.isArray(raw.categories)) return "A pack needs a list of categories.";
  if (raw.categories.length > MAX_CATEGORIES) return `A pack may have at most ${MAX_CATEGORIES} categories.`;
  const categories: PackCategory[] = [];
  const seen = new Map<string, number>();
  for (let i = 0; i < raw.categories.length; i++) {
    const c: unknown = raw.categories[i];
    const n = i + 1;
    if (!isObject(c) || typeof c.name !== "string" || c.name.trim() === "" || c.name.trim().length > MAX_CATEGORY_NAME) {
      return `Category ${n} needs a name of 1 to ${MAX_CATEGORY_NAME} characters.`;
    }
    if (!isSide(c.side)) return `Category ${n} ("${c.name.trim()}") needs a side: income, spending or saving.`;
    const supplied = c.name.trim();
    const reserved = [...PACK_INCOME_NAMES, ...PACK_SAVING_NAMES, "Charity"];
    const cname = reserved.find((name) => key(name) === key(supplied)) ?? supplied;
    const first = seen.get(key(cname));
    if (first !== undefined) return `Category ${n} ("${cname}") has the same name as category ${first} ("${categories[first - 1].name}").`;
    seen.set(key(cname), n);
    const locked = Object.keys(LOCKED_SIDES).find((l) => key(l) === key(cname));
    if (locked && LOCKED_SIDES[locked] !== c.side) return `"${locked}" must be ${LOCKED_SIDES[locked] === "income" ? "an" : "a"} ${LOCKED_SIDES[locked]} category.`;
    if (c.side === "income" && !PACK_INCOME_NAMES.some((p) => key(p) === key(cname))) {
      return `Category ${n} ("${cname}") is marked income. Income categories are Paychecks, Interest, Dividends and Other Income; the app's figures read no other name as income.`;
    }
    if (c.side === "saving" && !PACK_SAVING_NAMES.some((p) => key(p) === key(cname))) {
      return `Category ${n} ("${cname}") is marked saving. Saving categories are Investing and Retirement; the app's figures read no other name as saving.`;
    }
    if (c.side === "spending" && isIncomeCategory(cname)) {
      return `Category ${n} ("${cname}") is marked spending, but the app's figures would count that name as income. Give it another name.`;
    }
    categories.push({ name: cname, side: c.side });
  }
  for (const locked of Object.keys(LOCKED_SIDES)) {
    if (!seen.has(key(locked))) return `The pack needs the category "${locked}". The app's figures read it by name.`;
  }
  const canonical = new Map(categories.map((c) => [key(c.name), c.name]));

  if (!Array.isArray(raw.groups)) return "A pack needs a list of groups.";
  if (raw.groups.length > MAX_GROUPS) return `A pack may have at most ${MAX_GROUPS} groups.`;
  const groups: PackGroup[] = [];
  for (let i = 0; i < raw.groups.length; i++) {
    const g = raw.groups[i];
    const n = i + 1;
    if (!isObject(g) || typeof g.name !== "string" || g.name.trim() === "" || g.name.trim().length > MAX_GROUP_NAME) {
      return `Group ${n} needs a name of 1 to ${MAX_GROUP_NAME} characters.`;
    }
    if (!Array.isArray(g.categories) || !g.categories.every((c) => typeof c === "string")) return `Group ${n} ("${g.name.trim()}") needs a list of category names.`;
    const list: string[] = [];
    for (const c of g.categories as string[]) {
      const found = canonical.get(key(c));
      if (found === undefined) return `Group ${n} ("${g.name.trim()}") lists "${c}", which is not one of the pack's categories.`;
      list.push(found);
    }
    groups.push({ name: g.name.trim(), categories: list });
  }

  if (!Array.isArray(raw.rules)) return "A pack needs a list of rules.";
  if (raw.rules.length > MAX_RULES) return `A pack may have at most ${MAX_RULES} rules.`;
  const rules: PackRule[] = [];
  const ruleIds = new Map<string, number>();
  const matches = new Map<string, number>();
  for (let i = 0; i < raw.rules.length; i++) {
    const r = raw.rules[i];
    const n = i + 1;
    if (!isObject(r) || typeof r.name !== "string" || r.name.trim() === "") return `Rule ${n} needs a store name.`;
    const rname = r.name.trim();
    if (typeof r.id !== "string" || !PACK_ID_PATTERN.test(r.id)) return `Rule ${n} ("${rname}") needs an id of lower case letters, digits and hyphens.`;
    const dup = ruleIds.get(r.id);
    if (dup !== undefined) return `Rule ${n} ("${rname}") has the same id as rule ${dup}.`;
    ruleIds.set(r.id, n);
    if (typeof r.match !== "string") return `Rule ${n} ("${rname}") needs text to match.`;
    const match = r.match.trim();
    if (match.length < MIN_MATCH) return `Rule ${n} ("${rname}") matches "${match}". A match needs at least ${MIN_MATCH} characters, or it would file almost everything.`;
    const previous = matches.get(key(match));
    if (previous !== undefined) return `Rule ${n} ("${rname}") matches the same text as rule ${previous}. Keep just one of them.`;
    matches.set(key(match), n);
    const cat = typeof r.category === "string" ? canonical.get(key(r.category)) : undefined;
    if (cat === undefined) return `Rule ${n} ("${rname}") files into "${String(r.category ?? "")}", which is not one of the pack's categories.`;
    const rule: PackRule = { id: r.id, name: rname, match, category: cat };
    if (r.skips !== undefined) {
      if (typeof r.skips !== "string" || !key(r.skips).includes(key(match))) {
        return `Rule ${n} ("${rname}") skips "${String(r.skips)}", which does not contain its match "${match}".`;
      }
      rule.skips = r.skips.trim();
    }
    rules.push(rule);
  }

  return { format: 1, id, name: name.trim(), description: description.trim(), categories, groups, rules };
}

/** Reads a pack file's text: a leading byte order mark is ignored; text over 256 KB is refused. */
export function parsePackText(text: string): StarterPack | string {
  if (new TextEncoder().encode(text).length > MAX_PACK_BYTES) return "The file is larger than 256 KB.";
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return "The file is not valid JSON.";
  }
  // JSON.parse has already checked syntax. Scan string tokens and nesting so keys are
  // compared within each object, including escaped spellings, without recursive parsing.
  const objects: (Set<string> | null)[] = [];
  for (const token of body.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]]/g)) {
    const text = token[0];
    if (text === "{") objects.push(new Set());
    else if (text === "[") objects.push(null);
    else if (text === "}" || text === "]") objects.pop();
    else if (/^\s*:/.test(body.slice(token.index + text.length))) {
      const keys = objects[objects.length - 1];
      const name: string = JSON.parse(text);
      if (keys?.has(name)) return `The file repeats the key "${name}" in one object. Keep just one value.`;
      keys?.add(name);
    }
  }
  return cleanStarterPack(parsed);
}

/** Today's standard set, as a pack. */
export function standardPack(): StarterPack {
  return {
    format: 1,
    id: STANDARD_PACK_ID,
    name: "Standard US household",
    description: "The standard categories for a US household, with rules for well-known national stores.",
    categories: STANDARD_CATEGORIES.map(({ name, side }) => ({ name, side })),
    groups: STARTER_LIFESTYLE_GROUPS.map((g) => ({ name: g.name, categories: [...g.categories] })),
    rules: STARTER_RULES.map((r) => ({
      id: r.id, name: r.name, match: r.match, category: r.planningCategory, ...(r.skips !== undefined ? { skips: r.skips } : {}),
    })),
  };
}

export function packGroupsToLifestyle(groups: PackGroup[]): LifestyleGroup[] {
  return groups.map((g, i) => ({ id: i + 1, name: g.name, categories: [...g.categories] }));
}

/** True when both lists have the same group names and categories, in the same order. */
export function sameGroups(a: PackGroup[], b: LifestyleGroup[]): boolean {
  return a.length === b.length && a.every((g, i) => g.name === b[i].name && g.categories.length === b[i].categories.length
    && g.categories.every((c, j) => c === b[i].categories[j]));
}

export function packRulesAsStarter(pack: StarterPack): StarterRule[] {
  return pack.rules.map((r) => ({
    id: r.id, name: r.name, match: r.match, planningCategory: r.category, ...(r.skips !== undefined ? { skips: r.skips } : {}),
  }));
}
