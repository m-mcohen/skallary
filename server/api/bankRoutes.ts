import { Router } from "express";
import * as connectorService from "../services/connectorService.js";
import { activeFeed } from "../feeds/registry.js";
import { isSampleInstance, SAMPLE_NO_BANK } from "../instance.js";

export function bankRoutes(): Router {
  const r = Router();
  for (const prefix of ["/bank", "/simplefin"]) {
    // The setup token is read from a file on disk, never a request body: it
    // decodes to credentials for every linked bank.
    r.get(`${prefix}/status`, (_req, res) => {
      const status = connectorService.getStatus();
      const feed = activeFeed();
      res.json(prefix === "/bank" ? { ...status, feed: { id: feed.id, name: feed.name } } : status);
    });

    // Sample data is never linked to a bank. Refuse bank actions on the server.
    r.use([`${prefix}/connect`, `${prefix}/reconnect`, `${prefix}/disconnect`, `${prefix}/sync`], (_req, res, next) => {
      if (!isSampleInstance()) return next();
      res.status(403).json({ ok: false, error: SAMPLE_NO_BANK });
    });

    r.post(`${prefix}/connect`, async (_req, res) => {
      try {
        res.json(await connectorService.connect());
      } catch (e) {
        res.status(400).json({ ok: false, error: String(e instanceof Error ? e.message : e) });
      }
    });

    // Replaces a dead access url with a fresh setup token from the same file.
    r.post(`${prefix}/reconnect`, async (_req, res) => {
      try {
        res.json(await connectorService.reconnect());
      } catch (e) {
        res.status(400).json({ ok: false, error: String(e instanceof Error ? e.message : e) });
      }
    });

    r.post(`${prefix}/disconnect`, async (req, res) => {
      if (req.body?.confirmed !== true) {
        res.status(400).json({ ok: false, error: "Confirm that you want to disconnect your banks." });
        return;
      }
      try {
        await connectorService.disconnect();
        res.status(204).end();
      } catch (e) {
        res.status(500).json({ ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    });

    r.post(`${prefix}/sync`, async (_req, res) => {
      try {
        res.json({ ok: true, summary: await connectorService.sync() });
      } catch (e) {
        // "Not connected" is a user-fixable setup problem, not a server fault.
        res.status(400).json({ ok: false, error: String(e instanceof Error ? e.message : e) });
      }
    });

    // Re-walk SimpleFIN's full window rather than only the days since last sync.
    r.post(`${prefix}/reset-backfill`, (req, res) => {
      const days = Number(req.body?.days);
      connectorService.resetBackfillBookmarks(Number.isFinite(days) && days > 0 ? days : undefined);
      res.json({ ok: true });
    });
  }
  return r;
}
