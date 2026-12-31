// Filing, and every other change to transactions, the rules that file them and merchant names.
import type { HistoryEntry } from "../../../src/domain/history.js";
import type { CategorizationRule } from "../../../src/domain/rules.js";
import {
  adjustmentLook, charityMarkLook, dismissalsLook, filingLook, hsaMarkLook, mappingLook, packName, renamesLook, ruleLook,
  rulesLook, starterLook, transactionName, transactionNoteLook,
} from "../looks.js";
import { differences, entry, line, must, text, type Action, type ActionTable } from "./common.js";

// --- Filing ----------------------------------------------------------------------------------------

/** "Filed <merchant>" from its log row. An unfiled row has no old category to name. */
function filed(id: number): HistoryEntry[] {
  const row = must(filingLook(id));
  const none = row.fromCategory === "Uncategorized" || row.fromCategory === row.toCategory;
  return [entry("transaction", "filed", row.sourceTransactionId, row.label, `Filed ${row.label}`,
    none ? null : row.fromCategory, row.toCategory)];
}

function unfiled(id: number): HistoryEntry[] {
  const row = must(filingLook(id));
  return [entry("transaction", "filed", row.sourceTransactionId, row.label, `Undid the filing of ${row.label}`,
    row.fromCategory === row.toCategory ? null : row.toCategory, row.fromCategory)];
}

// --- One transaction -------------------------------------------------------------------------------

/** A line about one transaction. `said` gets the name the Transactions screen shows. */
function about(table: string, id: string, said: (name: string) => string): HistoryEntry {
  const name = transactionName(id);
  return line("transaction", `${table}:${id}`, name, said(name ?? "a transaction"));
}

// Only that the note moved, never what it says.
const noteAction: Action = {
  look: (c) => transactionNoteLook(c.params.id),
  entries: (c, before, after) => {
    const word = before === null ? "Added" : after === null ? "Deleted" : "Changed";
    return [about("note", c.params.id, (name) => `${word} the note on ${name}`)];
  },
};

const markAction = (table: string, what: string, look: (id: string) => unknown): Action => ({
  look: (c) => look(c.params.id.trim()),
  entries: (c, _before, after) => [about(table, c.params.id.trim(), (name) =>
    `${after === null ? "Cleared" : "Changed"} the ${what} mark on ${name}`)],
});
const charityMark = markAction("charity-mark", "charity", charityMarkLook);
const hsaMark = markAction("hsa-mark", "HSA", hsaMarkLook);

/** A saved change to how transactions count: to one, or (with no id) to all that match a category and amount. */
function adjusted(sourceTransactionId: string | null, undone: boolean): HistoryEntry {
  const word = undone ? "Undid a change to" : "Changed";
  if (sourceTransactionId === null) return line("transaction", "adjustment:matching", null, `${word} how matching transactions count`);
  const name = transactionName(sourceTransactionId);
  return line("transaction", `adjustment:${sourceTransactionId}`, name, `${word} one transaction${name === null ? "" : ` from ${name}`}`);
}

// --- Rules, categories and merchants ---------------------------------------------------------------

function ruleLine(word: "Added" | "Deleted", rule: CategorizationRule): HistoryEntry {
  const match = rule.payeeContains || rule.memoContains || rule.descriptionContains || null;
  return line("transaction", `rule:${rule.id}`, match, match ? `${word} the filing rule for ${match}` : `${word} a filing rule`);
}

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const renameAction: Action = {
  look: () => renamesLook(),
  entries: (_c, before: ReturnType<typeof renamesLook>, after: ReturnType<typeof renamesLook>) =>
    differences(before, after).map(({ key, was, is }) => (is
      ? line("transaction", `rename:${key}`, is.displayName, "Renamed a merchant", is.sourceName, is.displayName)
      : line("transaction", `rename:${key}`, was!.sourceName, `Removed the new name for ${was!.sourceName}`))),
};

const dismissalAction: Action = {
  look: () => dismissalsLook(),
  entries: (_c, before: Record<string, boolean>, after: Record<string, boolean>) =>
    differences(before, after).map(({ key, is }) =>
      line("transaction", `merge:${key}`, null, `${is ? "Dismissed" : "Brought back"} a suggested merchant merge`)),
};

export const transactionRows: ActionTable = {
  "POST /categorizations": { entries: (c) => filed(c.answer.id) },
  "POST /review/file": {
    entries: (c) => (c.answer.rows as { filingId: number | null }[]).flatMap((r) => (r.filingId === null ? [] : filed(r.filingId))),
  },
  "POST /categorizations/:id/undo": { entries: (c) => (c.answer.undone ? unfiled(Number(c.params.id)) : []) },

  "PUT /transaction-notes/:id": noteAction,
  "PUT /maaser-marks/:id": charityMark,
  "DELETE /maaser-marks/:id": charityMark,
  "PUT /pots/hsa/marks/:id": hsaMark,
  "DELETE /pots/hsa/marks/:id": hsaMark,
  "POST /transaction-adjustments": {
    entries: (c) => [adjusted(c.body.matchKind === "id" ? c.body.sourceTransactionId : null, false)],
  },
  "DELETE /transaction-adjustments/:id": {
    look: (c) => adjustmentLook(c.params.id),
    entries: (_c, before, after) => (before && !after ? [adjusted(before.sourceTransactionId, true)] : []),
  },

  "POST /category-mappings": {
    look: (c) => mappingLook(c.body?.source),
    stays: true,
    // A blank target is stored as it is: the category's spending then sits on no budget line.
    entries: (c, _before, after: string) => [line("transaction", `mapping:${c.body.source}`, c.body.source, text(after)
      ? `Mapped the bank category ${c.body.source} to ${after}`
      : `Left the bank category ${c.body.source} with no budget line`)],
  },
  "POST /bootstrap-mappings": {
    entries: (c) => (c.answer.added
      ? [line("transaction", "mapping:bootstrap", null, `Added ${counted(c.answer.added, "bank category", "bank categories")}`)]
      : []),
  },
  "POST /rules": { entries: (c) => [ruleLine("Added", must(ruleLook(c.answer.id)))] },
  "DELETE /rules/:id": {
    look: (c) => ruleLook(Number(c.params.id)),
    entries: (_c, before, after) => (before && !after ? [ruleLine("Deleted", before)] : []),
  },
  "POST /rules/bootstrap": {
    entries: (c) => (c.answer.created
      ? [line("transaction", "rule:bootstrap", null, `Added ${counted(c.answer.created, "filing rule", "filing rules")} from history`)]
      : []),
  },
  "POST /rules/rederive": {
    look: () => rulesLook(),
    entries: () => [line("transaction", "rule:rederive", null, "Rebuilt the learned filing rules")],
  },

  "PUT /merchant-renames": renameAction,
  "DELETE /merchant-renames": renameAction,
  "PUT /merchant-suggestion-dismissals": dismissalAction,
  "DELETE /merchant-suggestion-dismissals": dismissalAction,

  "POST /packs/:id/apply": {
    look: () => starterLook(),
    entries: (c, before: ReturnType<typeof starterLook>, after: ReturnType<typeof starterLook>) => {
      // The saved pack applied again, adding nothing: only the choice of how to file moved.
      const added = (s: ReturnType<typeof starterLook>) => JSON.stringify([s.mappings, s.rules, s.groups]);
      if (before.pack === c.params.id && added(before) === added(after)) {
        return [line("setting", "starter-filing", null, "Changed the starter filing choice")];
      }
      const name = packName(text(c.params.id));
      return [line("transaction", `pack:${c.params.id}`, name, `Added the starter pack "${name}"`)];
    },
  },
  "POST /setup/starter": {
    look: () => starterLook(),
    entries: () => [line("transaction", "starter", null, "Chose the starter categories and rules")],
  },
};
