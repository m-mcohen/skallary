// src/domain/starter-rename-pairs.ts -- the two starter lines that were renamed once (see
// src/data/starter-category-renames.node.ts), old name to new name.
export const STARTER_RENAME_PAIRS: readonly { from: string; to: string }[] = [
  { from: "Gas", to: "Gasoline" },
  { from: "Gas & Electric", to: "Utilities" },
];

/**
 * A restored or linked category choice, brought up to date after the starter rename. Used only at
 * the moment a choice is restored, never on a pick the person makes on the screen. An old name
 * becomes the new one only when the mapping sends old to new (the rename ran) AND the old name is
 * not a planning line the screen can show: not a mapping target (Natural Gas to Gas) and not in
 * `known`, the planning lines the screen already has (its history). `mapping` is null before the
 * screen's mappings load (nothing changes).
 */
export function carryRenamedCategories(
  chosen: string[],
  mapping: Readonly<Record<string, string>> | null,
  known: Iterable<string> = [],
): string[] {
  if (!mapping) return chosen;
  const lines = new Set([...Object.values(mapping), ...known]);
  const next = chosen.map((c) => {
    const pair = STARTER_RENAME_PAIRS.find((p) => p.from === c);
    return pair && Object.prototype.hasOwnProperty.call(mapping, c) && mapping[c] === pair.to && !lines.has(c) ? pair.to : c;
  });
  return next.some((c, i) => c !== chosen[i]) ? [...new Set(next)] : chosen;
}
