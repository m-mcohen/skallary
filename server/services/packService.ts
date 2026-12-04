// server/services/packService.ts -- starter packs: the built-in ones in the repo's packs folder, the
// household's own in the packs folder inside the app's data folder, and applying one. A pack only ever
// adds categories and rules (starterService does that); here the household's own groups are also
// protected. A request names a pack by id, and the id is checked before any file is read.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { dataFolder } from "../../src/data/data-folder.node.js";
import { STARTER_LIFESTYLE_GROUPS } from "../../src/domain/lifestyle-groups.js";
import type { StarterFiling } from "../../src/domain/setup-progress.js";
import {
  MAX_PACK_BYTES, PACK_ID_PATTERN, packGroupsToLifestyle, parsePackText, sameGroups, type StarterPack,
} from "../../src/domain/starter-pack.js";
import { inFinanceTransaction, sqliteFinanceRepository } from "../repositories/sqliteFinanceRepository.js";
import { getLifestyleGroupsStored, setLifestyleGroups } from "./settingsService.js";
import { applyStarterFiling, previewStarterFiling } from "./starterService.js";

export const STARTER_PACK_KEY = "starter_pack";

export interface PackSummary {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  categoryCount: number;
  ruleCount: number;
  problem: string | null;
}

export interface PackOutcome {
  categoriesAdded: number;
  rulesAdded: number;
  groups: "saved" | "kept" | "standard";
  note: string | null;
}

const BUILT_IN_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../packs");
const userDir = () => join(dataFolder(), "packs");

interface Entry { id: string; name: string; builtIn: boolean; pack: StarterPack | null; problem: string | null }

function jsonFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".json")).sort();
  } catch {
    return [];
  }
}

function readFile(dir: string, file: string): StarterPack | string {
  try {
    const path = join(dir, file);
    const entry = lstatSync(path);
    const resolved = entry.isSymbolicLink() || !entry.isFile() ? null : relative(realpathSync(dir), realpathSync(path));
    if (resolved === null || isAbsolute(resolved) || resolved === ".." || resolved.startsWith(`..${sep}`)) {
      return "Pack files must be regular files inside the packs folder, not links.";
    }
    if (entry.size > MAX_PACK_BYTES) return "The file is larger than 256 KB.";
    return parsePackText(readFileSync(path, "utf8"));
  } catch {
    return "The file could not be read.";
  }
}

/** Built-in packs first, then the household's own. A file that fails its check is kept, with its problem. */
function entries(): Entry[] {
  const out: Entry[] = [];
  const taken = new Set<string>();
  for (const file of jsonFiles(BUILT_IN_DIR)) {
    const result = readFile(BUILT_IN_DIR, file);
    if (typeof result === "string") {
      out.push({ id: file, name: file, builtIn: true, pack: null, problem: result });
      continue;
    }
    taken.add(result.id);
    out.push({ id: result.id, name: result.name, builtIn: true, pack: result, problem: null });
  }
  const builtInIds = new Set(taken);
  if (existsSync(userDir())) {
    for (const file of jsonFiles(userDir())) {
      const result = readFile(userDir(), file);
      if (typeof result === "string") {
        out.push({ id: file, name: file, builtIn: false, pack: null, problem: result });
      } else if (builtInIds.has(result.id)) {
        out.push({ id: file, name: file, builtIn: false, pack: null, problem: "This file has the same id as a built-in pack. Give it another id." });
      } else if (taken.has(result.id)) {
        out.push({ id: file, name: file, builtIn: false, pack: null, problem: "Another pack file has the same id. Give it another id." });
      } else {
        taken.add(result.id);
        out.push({ id: result.id, name: result.name, builtIn: false, pack: result, problem: null });
      }
    }
  }
  return out;
}

export function listPacks(): PackSummary[] {
  return entries().map((e) => ({
    id: e.id,
    name: e.name,
    description: e.pack?.description ?? "",
    builtIn: e.builtIn,
    categoryCount: e.pack?.categories.length ?? 0,
    ruleCount: e.pack?.rules.length ?? 0,
    problem: e.problem,
  }));
}

export function getPack(id: string): StarterPack {
  const found = typeof id === "string" && PACK_ID_PATTERN.test(id) ? entries().find((e) => e.id === id && e.pack) : undefined;
  if (!found?.pack) throw new Error(`There is no starter pack called "${String(id)}".`);
  return found.pack;
}

/** One function for both: `write` false counts what would happen and changes nothing. */
function run(id: string, choice: StarterFiling, ruleIds: string[] | undefined, write: boolean): PackOutcome {
  const pack = getPack(id);
  const counts = write ? applyStarterFiling(choice, ruleIds, pack) : previewStarterFiling(choice, ruleIds, pack);
  let groups: PackOutcome["groups"];
  let note: string | null = null;
  if (sameGroups(pack.groups, STARTER_LIFESTYLE_GROUPS)) {
    groups = "standard";
  } else if (getLifestyleGroupsStored() !== null) {
    groups = "kept";
    note = "Your own groups were kept. The pack's groups were not applied.";
  } else {
    groups = "saved";
    note = write
      ? "The pack's groups are now your groups. This changes how spending is grouped on What if."
      : "The pack's groups would become your groups. This would change how spending is grouped on What if.";
    if (write) setLifestyleGroups(packGroupsToLifestyle(pack.groups));
  }
  if (write) sqliteFinanceRepository().setSetting(STARTER_PACK_KEY, pack.id);
  return { ...counts, groups, note };
}

export const previewPack = (id: string, choice: StarterFiling, ruleIds?: string[]): PackOutcome => run(id, choice, ruleIds, false);
export const applyPack = (id: string, choice: StarterFiling, ruleIds?: string[]): PackOutcome =>
  inFinanceTransaction(() => run(id, choice, ruleIds, true));
