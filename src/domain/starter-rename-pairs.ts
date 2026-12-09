// src/domain/starter-rename-pairs.ts -- the two starter lines that were renamed once (see
// src/data/starter-category-renames.node.ts), old name to new name.
export const STARTER_RENAME_PAIRS: readonly { from: string; to: string }[] = [
  { from: "Gas", to: "Gasoline" },
  { from: "Gas & Electric", to: "Utilities" },
];

/**
 * A remembered or linked category choice, brought up to date: an old name the household's history
 * no longer has, whose new name it does have, becomes the new name. A household that kept the old
 * name (a skipped pair) is left alone. `options` is every category the history has.
 */
export function carryRenamedCategories(chosen: string[], options: readonly string[] | null): string[] {
  if (!options) return chosen;
  const next = chosen.map((c) => {
    const pair = STARTER_RENAME_PAIRS.find((p) => p.from === c);
    return pair && !options.includes(c) && options.includes(pair.to) ? pair.to : c;
  });
  return next.some((c, i) => c !== chosen[i]) ? [...new Set(next)] : chosen;
}
