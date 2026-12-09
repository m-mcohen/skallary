/**
 * The figure check numbers categories (line-3, category-5) instead of naming them, so
 * its figure ids carry no personal wording. The number used to be the position in an
 * alphabetical list, so renaming "Gas & Electric" to "Utilities" moved the line and
 * every figure id after it. Here a renamed pair sorts as its new name, so a category
 * keeps the same number before and after the rename. Ordering only: figures are never
 * merged, and if the old and new names both exist they stay two separate entries.
 */
import { STARTER_RENAME_PAIRS } from "../../src/domain/starter-rename-pairs.js";

export const FIGURE_RENAME_PAIRS: Readonly<Record<string, string>> = Object.fromEntries(STARTER_RENAME_PAIRS.map((p) => [p.from, p.to]));

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const identity = (name: string) => Object.hasOwn(FIGURE_RENAME_PAIRS, name) ? FIGURE_RENAME_PAIRS[name]! : name;

export function figureCategoryOrder(names: string[]): string[] {
  return [...new Set(names)].sort((a, b) => order(identity(a), identity(b)) || order(a, b));
}
