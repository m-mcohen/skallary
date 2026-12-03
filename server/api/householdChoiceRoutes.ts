// server/api/householdChoiceRoutes.ts -- the routes for what a household chooses: its page layout
// (and, in later changes, Dashboard cards, first steps and starter packs). Mounted from app.ts
// with one line, under /api, beside routes().
import { Router, type Response } from "express";
import { getDashboardLayout, getPageLayout, setDashboardLayout, setPageLayout } from "../services/layoutService.js";

/** A refused value: 400 with the plain message; nothing has been written. */
function refuse(res: Response, e: unknown): void {
  res.status(400).json({ error: String(e instanceof Error ? e.message : e) });
}

export function householdChoiceRoutes(): Router {
  const r = Router();

  /** GET returns the stored value; PUT checks the body, saves it, and returns what was saved. */
  function getPut(path: string, get: () => unknown, set: (body: unknown) => void): void {
    r.get(path, (_req, res) => res.json(get()));
    r.put(path, (req, res) => {
      try {
        set(req.body);
        res.status(200).json(get());
      } catch (e) {
        refuse(res, e);
      }
    });
  }

  getPut("/settings/page-layout", getPageLayout, setPageLayout);
  getPut("/settings/dashboard-layout", getDashboardLayout, setDashboardLayout);

  return r;
}
