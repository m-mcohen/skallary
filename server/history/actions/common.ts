// What every part of the table is written with.
import { formatCents, formatWholeDollars } from "../../../src/domain/money.js";
import type { HistoryEntry, HistoryKind, HistoryVerb } from "../../../src/domain/history.js";

export interface ActionContext { params: Record<string, string>; query: Record<string, unknown>; body: any; answer: any }
export interface Action {
  look?: (c: ActionContext) => unknown; // run before and after; equal means nothing changed: no line
  stays?: boolean; // the record the look reads exists after every success: null then means it was not found
  entries: (c: ActionContext, before: any, after: any) => HistoryEntry[];
}
export const NOT_RECORDED = "not recorded";
/** A key is "METHOD /path" as registeredRoutes() gives it (server/api/contract.ts). */
export type ActionTable = Record<string, Action | typeof NOT_RECORDED>;

export const money = (cents: number) => (cents % 100 === 0 ? formatWholeDollars(cents) : formatCents(cents));
export const moneyOrNull = (cents: number | null) => (cents === null ? null : money(cents));
export const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A record that must be there after a success. Throwing gets the change noted as missed, not dropped. */
export function must<T>(record: T | null | undefined): T {
  if (record === null || record === undefined) throw new Error("A changed record was not found.");
  return record;
}

export function entry(
  kind: HistoryKind, verb: HistoryVerb, thingId: string, thingName: string | null, said: string,
  oldValue: string | null = null, newValue: string | null = null,
): HistoryEntry {
  return { kind, verb, thingId, thingName, said, oldValue, newValue };
}

const VERBS: Record<string, HistoryVerb> = { Added: "added", Changed: "changed", Deleted: "deleted" };

/** A line whose verb is its first word; any other first word is `did`. Filings name theirs with entry(). */
export function line(
  kind: HistoryKind, thingId: string, thingName: string | null, said: string,
  oldValue: string | null = null, newValue: string | null = null,
): HistoryEntry {
  return entry(kind, VERBS[said.split(" ")[0]] ?? "did", thingId, thingName, said, oldValue, newValue);
}

/** The keys that were added, changed or removed between two looks. */
export function differences<T>(before: Record<string, T>, after: Record<string, T>): { key: string; was?: T; is?: T }[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({ key, was: before[key], is: after[key] }));
}
