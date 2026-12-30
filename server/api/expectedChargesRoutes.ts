import { Router, type ErrorRequestHandler } from "express";
import { expectedChargesService } from "../services/expectedChargesService.js";

function chargeId(value: string): number {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(id)) throw new Error("Choose an expected charge.");
  return id;
}

/** Monthly charges the household expects but has not paid yet. */
export function expectedChargesRoutes(): Router {
  const r = Router();
  r.get("/expected-charges", (_req, res) => res.json(expectedChargesService().list()));
  r.post("/expected-charges", (req, res) => res.json(expectedChargesService().add(req.body)));
  r.put("/expected-charges/:id", (req, res) => res.json(expectedChargesService().update(chargeId(req.params.id), req.body)));
  r.delete("/expected-charges/:id", (req, res) => {
    expectedChargesService().remove(chargeId(req.params.id));
    res.status(204).end();
  });

  const fail: ErrorRequestHandler = (error, _req, res, _next) => {
    res.status(400).json({ ok: false, error: error instanceof Error && error.name === "Error" && !("code" in error) ? error.message : "The request could not be completed. Nothing was changed." });
  };
  r.use(fail);
  return r;
}
