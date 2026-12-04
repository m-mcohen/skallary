// server/api/householdChoiceRoutes.ts -- the routes for what a household chooses: its page layout
// (and, in later changes, Dashboard cards, first steps and starter packs). Mounted from app.ts
// with one line, under /api, beside routes().
import { Router, type Response } from "express";
import { getHouseholdFeatures, setHouseholdFeatures } from "../services/householdFeaturesService.js";
import { starterPackSelection } from "../services/starterService.js";
import { beginFirstSteps, getFirstSteps, markLayoutOpened, setFirstSteps } from "../services/firstStepsService.js";
import { applyPack, getPack, listPacks, previewPack } from "../services/packService.js";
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
  getPut("/settings/household-features", getHouseholdFeatures, setHouseholdFeatures);
  getPut("/settings/dashboard-layout", getDashboardLayout, setDashboardLayout);

  // First steps: the view is worked out from the app's real state; the PUT is the household's own choice.
  getPut("/settings/first-steps", getFirstSteps, setFirstSteps);
  r.get("/first-steps", (_req, res) => res.json(getFirstSteps()));
  r.post("/first-steps/begin", (_req, res) => {
    beginFirstSteps();
    res.status(204).end();
  });
  r.post("/first-steps/layout-opened", (_req, res) => {
    markLayoutOpened();
    res.status(204).end();
  });

  // Starter packs: list, read, preview (writes nothing) and apply.
  r.get("/packs", (_req, res) => res.json(listPacks()));
  r.get("/packs/:id", (req, res) => {
    try {
      const pack = getPack(req.params.id);
      res.json(req.query.forSetup === "1" ? starterPackSelection(pack) : pack);
    } catch (e) {
      refuse(res, e);
    }
  });
  r.get("/packs/:id/preview", (req, res) => {
    try {
      const ids = typeof req.query.ruleIds === "string" && req.query.ruleIds !== "" ? req.query.ruleIds.split(",") : undefined;
      res.json(previewPack(req.params.id, req.query.choice as never, ids));
    } catch (e) {
      refuse(res, e);
    }
  });
  r.post("/packs/:id/apply", (req, res) => {
    try {
      res.json(applyPack(req.params.id, req.body?.choice, req.body?.ruleIds));
    } catch (e) {
      refuse(res, e);
    }
  });

  return r;
}
