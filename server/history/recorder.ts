// Writes who changed what, around the routes, without their knowing: a look before, the route, a look
// after, and the lines before the answer goes out. Recording never changes a change or its answer. What
// goes wrong is noted as missed and logged by route only, never with a body or an address.
import type { Request, RequestHandler, Response } from "express";
import { historyStore } from "../../src/data/history.store.js";
import type { HistoryEntry, Who } from "../../src/domain/history.js";
import { openRepo } from "../db/openDb.js";
import type { SyncSummary } from "../feeds/bankFeed.js";
import { bankSyncLine, findAction, NOT_RECORDED, type ActionContext } from "./actions.js";

const MISSED_AT = "history_missed_at";
const READS = new Set(["GET", "HEAD", "OPTIONS"]);
let missedAt: string | null = null;

/** Keeps the time, in memory and in the settings when they can be written. `route` is a key of ACTIONS. */
function missed(route?: string): void {
  missedAt = new Date().toISOString();
  if (route) console.error(`History: a change could not be recorded (${route})`);
  try {
    openRepo().setSetting(MISSED_AT, missedAt);
  } catch {
    // The time in memory stands until the next start.
  }
}

/** When a change last went unrecorded, or null. */
export function lastMissedAt(): string | null {
  let saved: string | null = null;
  try {
    saved = openRepo().getSetting(MISSED_AT);
  } catch {
    // Only what this run saw.
  }
  return [missedAt, saved].filter((t): t is string => !!t).sort().pop() ?? null;
}

/** A miss during a locked database is only in memory; saved once the database takes a line again. */
function saveMissedAt(): void {
  if (!missedAt) return;
  try {
    const saved = openRepo().getSetting(MISSED_AT);
    if (!saved || saved < missedAt) openRepo().setSetting(MISSED_AT, missedAt);
  } catch {
    // Tried again after the next line.
  }
}

const write = (who: Who, entries: HistoryEntry[]) => {
  if (!entries.length) return;
  historyStore(openRepo().connection()).write(who, entries);
  saveMissedAt();
};

/** The sync the server runs by itself as it starts, which no request asks for. */
export function recordAutomaticSync(summary: SyncSummary): void {
  try {
    write("auto", [bankSyncLine(summary)]);
  } catch {
    missed("POST /bank/sync");
  }
}

/** The first look, taken now; what it returns does the second look and writes, once the change is made. */
function watch(req: Request, whoAsked: (req: Request) => Who, answer: () => unknown): () => void {
  let key: string | undefined;
  try {
    const found = findAction(req.method, req.path);
    if (!found) {
      return () => {
        console.error("History: a change with no entry in the list was not recorded");
        missed();
      };
    }
    const { action } = found;
    if (action === NOT_RECORDED) return () => {};
    key = found.key;
    const who = whoAsked(req);
    // Read when used: a route may still replace the body after this.
    const context: ActionContext = {
      params: found.params,
      get query() { return req.query as Record<string, unknown>; },
      get body() { return req.body; },
      get answer() { return answer(); },
    };
    const before = action.look?.(context) ?? null;
    return () => {
      try {
        let after: unknown = null;
        if (action.look) {
          after = action.look(context) ?? null;
          if (action.stays && after === null) throw new Error("A changed record was not found.");
          if (JSON.stringify(before) === JSON.stringify(after)) return;
        }
        write(who, action.entries(context, before, after));
      } catch {
        missed(found.key);
      }
    };
  } catch {
    // A refused request changed nothing, so this is only noted if the route then succeeds.
    return () => missed(key);
  }
}

/** Mounted at /api after express.json(), before the routes. */
export function historyRecorder(who: (req: Request) => Who): RequestHandler {
  return (req, res, next) => {
    if (READS.has(req.method)) return next();
    let answer: unknown;
    const record = watch(req, who, () => answer);
    const json = res.json;
    res.json = function (this: Response, body?: unknown) {
      answer = body;
      return json.call(this, body);
    };
    const end = res.end;
    res.end = function (this: Response, ...args: unknown[]) {
      res.end = end;
      // record() catches everything itself: the answer always goes out.
      if (res.statusCode >= 200 && res.statusCode < 300) record();
      return (end as (...a: unknown[]) => Response).apply(this, args);
    } as Response["end"];
    next();
  };
}
