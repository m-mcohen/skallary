// server/api/historyRoutes.ts -- the two reads of the change history, for the page only. A person goes out
// as a code with the household's names beside it; no sign-in address is read here.
import { Router } from "express";
import { historyStore } from "../../src/data/history.store.js";
import { KIND_LABELS, type HistoryKind, type Who } from "../../src/domain/history.js";
import { openRepo } from "../db/openDb.js";
import { lastMissedAt } from "../history/recorder.js";
import { getHousehold } from "../services/settingsService.js";

const WHO: Record<Who, true> = { me: true, partner: true, auto: true, server: true, unknown: true, app: true };
const has = (of: object, key: string): boolean => Object.prototype.hasOwnProperty.call(of, key);

/** A comma separated list of known codes, each once. Null when it is anything else. */
function people(raw: unknown): Who[] | null {
  if (typeof raw !== "string") return null;
  const codes = raw.split(",");
  return codes.every((c) => has(WHO, c)) && new Set(codes).size === codes.length ? (codes as Who[]) : null;
}

export function historyRoutes(): Router {
  const r = Router();
  const store = () => historyStore(openRepo().connection());

  r.get("/history", (req, res) => {
    const { who, kind, before } = req.query;
    const refuse = (error: string) => void res.status(400).json({ error });
    const codes = who === undefined ? undefined : people(who);
    if (codes === null) return refuse("That is not a person in the history.");
    if (kind !== undefined && !(typeof kind === "string" && has(KIND_LABELS, kind))) {
      return refuse("That is not a kind of change in the history.");
    }
    if (before !== undefined && !(typeof before === "string" && /^[1-9]\d*$/.test(before) && Number.isSafeInteger(Number(before)))) {
      return refuse("That is not a place to continue the history from.");
    }
    const page = store().list({
      who: codes,
      kind: kind as HistoryKind | undefined,
      beforeId: before === undefined ? undefined : Number(before),
    });
    res.json({ ...page, people: store().people(), household: getHousehold(), missedAt: lastMissedAt() });
  });

  r.get("/history/names", (_req, res) => res.json({ names: store().names(), household: getHousehold() }));

  return r;
}
