// src/domain/history.ts -- what a line of the change history holds, and the words it is shown in.
import type { Household } from "./household.js";
import { formatShortDate, localDateIso } from "./period.js";

/** A code, never a sign-in address. `app`: this computer, with no sign-in settings. */
export type Who = "me" | "partner" | "auto" | "server" | "unknown" | "app";
export type HistoryKind = "budget" | "transaction" | "what-if" | "goal" | "wish" | "recurring" | "account" | "setting";
/** `did`: anything else, such as archiving or a sync. */
export type HistoryVerb = "added" | "changed" | "deleted" | "filed" | "did";

export interface HistoryEntry {
  kind: HistoryKind;
  verb: HistoryVerb;
  thingId: string;
  thingName: string | null;
  said: string;
  oldValue: string | null;
  newValue: string | null;
}
export interface HistoryLine extends HistoryEntry { id: number; at: string; who: Who }
export interface AddedChanged {
  added: { who: Who; at: string } | null;
  changed: { who: Who; at: string } | null;
}

/** One person's changes to one thing, told in the same words, within this long of the first are one line. */
export const MERGE_MINUTES = 10;
export const HISTORY_PAGE = 100;

export const KIND_LABELS: Record<HistoryKind, string> = {
  budget: "Budget",
  transaction: "Transactions",
  "what-if": "What-ifs",
  goal: "Goals",
  wish: "Wish List",
  recurring: "Recurring",
  account: "Accounts and banks",
  setting: "Settings",
};

/** Names are read when shown, so correcting one corrects every line. */
export function whoLabel(who: Who, h: Household | null): string {
  switch (who) {
    case "app":
      return h?.youName ?? "You";
    case "me":
      // Read by two people through the proxy, so never "You".
      return h?.youName ?? "Account owner";
    case "partner":
      return h?.partnerName ?? "Partner";
    case "auto":
      return "Automatic";
    case "server":
      return "On the server";
    case "unknown":
      return "Not recognized";
  }
}

export function lineText(line: HistoryEntry): string {
  const { said, verb, oldValue, newValue } = line;
  if (oldValue === null) return newValue === null ? said : `${said}: ${newValue}`;
  if (newValue === null) return `${said}: was ${oldValue}`;
  if (oldValue !== newValue) return `${said}: ${oldValue} to ${newValue}`;
  return verb === "changed" ? `${said}, then put it back to ${newValue}` : `${said}: ${newValue}`;
}

/** The local calendar date of a stored time. */
const localDay = (at: string) => localDateIso(new Date(at));

export function dayHeading(at: string, now: Date): string {
  const day = localDay(at);
  const today = localDateIso(now);
  if (day === today) return "Today";
  if (day === localDateIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "Yesterday";
  return formatShortDate(day, today);
}

/** "by Sam", or how the sentence says it when it was not a person we can name. */
function byWords(who: Who, h: Household): string {
  if (who === "auto") return "automatically";
  if (who === "server") return "on the server";
  if (who === "unknown") return "by someone not recognized";
  return `by ${whoLabel(who, h)}`;
}

/** "Added by Sam, Dec 31, 2026. Last changed by Alex, Jan 2." Null when there is no partner to tell apart, or nothing to say. */
export function addedByText(n: AddedChanged | undefined, h: Household | null, now: Date): string | null {
  if (!n || !h?.partnerName) return null;
  const today = localDateIso(now);
  const words = (verb: string, by: { who: Who; at: string }) =>
    `${verb} ${byWords(by.who, h)}, ${formatShortDate(localDay(by.at), today)}.`;
  const { added, changed } = n;
  const person = (who: Who) => (who === "app" ? "me" : who);
  const sameAsAdded = added && changed && person(added.who) === person(changed.who) && localDay(added.at) === localDay(changed.at);
  const parts = [added && words("Added", added), changed && !sameAsAdded && words("Last changed", changed)].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}
