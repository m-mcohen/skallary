// src/domain/starter-rename-pairs.ts -- the two starter lines that were renamed once (see
// src/data/starter-category-renames.node.ts), old name to new name.
export const STARTER_RENAME_PAIRS: readonly { from: string; to: string }[] = [
  { from: "Gas", to: "Gasoline" },
  { from: "Gas & Electric", to: "Utilities" },
];

/**
 * A remembered or linked category choice, brought up to date after the starter rename. The rename
 * leaves a mapping from the old bank name to the new line (Gas to Gasoline) only when it ran; a
 * skipped pair, or a household with its own mapping, has none. So an old name becomes the new one
 * only when the mapping says exactly that. `mapping` is the category mappings the screen has
 * loaded; null before they load (nothing changes).
 */
export function carryRenamedCategories(chosen: string[], mapping: Readonly<Record<string, string>> | null): string[] {
  if (!mapping) return chosen;
  const next = chosen.map((c) => {
    const pair = STARTER_RENAME_PAIRS.find((p) => p.from === c);
    return pair && Object.prototype.hasOwnProperty.call(mapping, c) && mapping[c] === pair.to ? pair.to : c;
  });
  return next.some((c, i) => c !== chosen[i]) ? [...new Set(next)] : chosen;
}
