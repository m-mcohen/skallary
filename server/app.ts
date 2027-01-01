// server/app.ts
// Express app assembly: UI (Vite/React, proxied) -> API (this) -> Services -> Repository.
import express from "express";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { routes } from "./api/routes.js";
import { householdChoiceRoutes } from "./api/householdChoiceRoutes.js";
import { historyRoutes } from "./api/historyRoutes.js";
import { potRoutes } from "./api/potRoutes.js";
import { allowedDevices, allowedHosts, makeOriginGuard } from "./security.js";
import { makeWhoAsked } from "./identity.js";
import { historyRecorder } from "./history/recorder.js";
import { readFile } from "node:fs/promises";
import { getTheme } from "./services/settingsService.js";
import { withTheme } from "./themedHtml.js";

// server/app.ts -> repo root is one level up.
const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = join(__dirname, "..", "dist");

export function buildApp(distDir: string = DIST): express.Express {
  const app = express();
  app.use(makeOriginGuard(allowedHosts(process.env), allowedDevices(process.env)));
  // Built beside the guard, so a wrong setting stops the start. The sign-in header it reads is believed
  // only because the guard ran first.
  const whoAsked = makeWhoAsked(process.env);
  app.use(express.json());
  app.use("/api", historyRecorder(whoAsked));
  app.use("/api", potRoutes());
  app.use("/api", routes());
  app.use("/api", householdChoiceRoutes());
  app.use("/api", historyRoutes());

  // Production mode: serve the built frontend from the same Node server, so
  // `node --import tsx server/index.ts` alone serves UI + API on one port
  // with no Vite involved. Mounted AFTER /api so API routes always win.
  // If dist/ doesn't exist yet (e.g. dev, before a build), express.static
  // simply never matches and the server still boots and serves /api fine.
  //
  // The page itself goes out with the saved theme written in (see themedHtml.ts), so the
  // first paint is already light or dark.
  const sendPage = async (res: express.Response): Promise<void> => {
    try {
      const html = await readFile(join(distDir, "index.html"), "utf8");
      res.type("html").send(withTheme(html, getTheme()));
    } catch {
      res.status(404).end();
    }
  };
  app.get(["/", "/index.html"], (_req, res) => void sendPage(res));
  app.use(express.static(distDir, { index: false }));

  // SPA fallback for client-side routing/deep links: any non-/api GET that
  // didn't match a static file returns index.html. The regex excludes /api
  // so API 404s never get swallowed into the SPA shell.
  app.get(/^\/(?!api\/).*/, (_req, res) => void sendPage(res));

  return app;
}
