// src/ui/lib/db-history.ts -- the two reads of the change history (server/api/historyRoutes.ts).
import type { Household } from "../../domain/household";
import type { AddedChanged, HistoryKind, HistoryLine, Who } from "../../domain/history";
import { api } from "./db";

export interface HistoryAnswer { lines: HistoryLine[]; more: boolean; people: Who[]; household: Household | null; missedAt: string | null }
export interface HistoryNamesAnswer { names: Record<string, AddedChanged>; household: Household | null }

export function getHistoryUI(q: { who?: Who[]; kind?: HistoryKind; before?: number }): Promise<HistoryAnswer> {
  const params = new URLSearchParams();
  if (q.who) params.set("who", q.who.join(","));
  if (q.kind) params.set("kind", q.kind);
  if (q.before !== undefined) params.set("before", String(q.before));
  const query = params.toString();
  return api(query ? `/history?${query}` : "/history");
}

export const getHistoryNamesUI = (): Promise<HistoryNamesAnswer> => api("/history/names");
