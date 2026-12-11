// server/api/potRoutes.ts -- the HSA's routes, under /api. Mounted from app.ts with one line,
// before routes(). Every refusal is 400 with the plain message; nothing has been written.
import { Router, type Response } from "express";
import {
  deleteHealthMark, forgetHealthAccount, getHealthLedger, getHealthPotState, listHealthMarks,
  saveHealthMark, saveHealthPot, setHealthAccount, setHealthLimit,
} from "../services/potService.js";

function refuse(res: Response, e: unknown): void {
  res.status(400).json({ error: String(e instanceof Error ? e.message : e) });
}

export function potRoutes(): Router {
  const r = Router();
  const answer = (res: Response, body: () => unknown, status = 200) => {
    try {
      const value = body();
      if (status === 204) res.status(204).end();
      else res.status(status).json(value);
    } catch (e) {
      refuse(res, e);
    }
  };

  r.get("/pots/hsa", (_req, res) => res.json(getHealthPotState()));
  r.put("/pots/hsa", (req, res) => answer(res, () => saveHealthPot(req.body)));
  r.put("/pots/hsa/account", (req, res) => answer(res, () => setHealthAccount((req.body as { accountId?: unknown } | undefined)?.accountId ?? null)));
  r.delete("/pots/hsa/accounts/:id", (req, res) => answer(res, () => forgetHealthAccount(req.params.id)));
  r.put("/pots/hsa/limits/:year", (req, res) =>
    answer(res, () => setHealthLimit(Number(req.params.year), (req.body as { limitCents?: unknown } | undefined)?.limitCents)));
  r.get("/pots/hsa/ledger", (req, res) => res.json(getHealthLedger(typeof req.query.today === "string" ? req.query.today : undefined)));
  r.get("/pots/hsa/marks", (_req, res) => res.json(listHealthMarks()));
  r.put("/pots/hsa/marks/:id", (req, res) => answer(res, () => saveHealthMark(req.params.id, req.body), 204));
  r.delete("/pots/hsa/marks/:id", (req, res) => answer(res, () => deleteHealthMark(req.params.id), 204));
  return r;
}
