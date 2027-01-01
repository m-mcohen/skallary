// Every action that changes something has a sentence in the history, or is on the not recorded list.
import { afterAll, beforeAll, expect, test } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express, { Router, type Express, type RequestHandler } from "express";
import { ACTIONS, findAction, NOT_RECORDED } from "../../server/history/actions.js";

const savedLocal = process.env.LOCALAPPDATA;
let app: Express;

beforeAll(async () => {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "skl-history-coverage-"));
  app = (await import("../../server/app.js")).buildApp();
});
afterAll(() => {
  if (savedLocal === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = savedLocal;
});

interface Layer {
  route?: { path: string | string[]; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
  path?: string;
  slash?: boolean; // mounted with no path of its own
  match(path: string): boolean;
}

/**
 * The changing routes under /api as "METHOD /path", and whatever the table could not speak for.
 * registeredRoutes() (server/api/contract.ts) reads the promised reads and writes; this one is
 * strict: a way of adding a route that it cannot name is a problem, never skipped.
 */
function survey(of: Express): { routes: string[]; problems: string[] } {
  const routes: string[] = [];
  const problems: string[] = [];
  const record = (route: NonNullable<Layer["route"]>, path: string) => {
    for (const method of Object.keys(route.methods).map((m) => m.toUpperCase())) {
      const key = `${method} ${path}`;
      if (method === "GET") continue;
      if (!["POST", "PUT", "DELETE"].includes(method)) problems.push(`not a method the history knows: ${key}`);
      else if (routes.includes(key)) problems.push(`added twice: ${key}`);
      else routes.push(key);
    }
  };
  const walk = (stack: Layer[]): void => {
    for (const layer of stack) {
      if (layer.route) for (const path of [layer.route.path].flat()) record(layer.route, path);
      else if (layer.handle?.stack) {
        if (layer.slash) walk(layer.handle.stack);
        else problems.push("a router is mounted under a path inside /api");
      }
    }
  };
  for (const layer of of.router.stack as unknown as Layer[]) {
    if (layer.route) {
      for (const path of [layer.route.path].flat()) if (typeof path === "string" && path.startsWith("/api/")) record(layer.route, path.slice(4));
    } else if (layer.handle?.stack) {
      if (layer.match("/api/x") && layer.path === "/api") walk(layer.handle.stack);
      else problems.push("a router is mounted somewhere other than /api");
    }
  }
  return { routes: routes.sort(), problems };
}

const changing = () => survey(app).routes;

test("every changing action has a sentence or is on the not recorded list", () => {
  expect(survey(app).problems).toEqual([]);
  expect(changing().filter((k) => !(k in ACTIONS))).toEqual([]);
  expect(Object.keys(ACTIONS).filter((k) => !changing().includes(k))).toEqual([]);
});

test("each path finds its own action and no other", () => {
  for (const k of changing()) {
    const [method, path] = k.split(" ");
    expect(findAction(method, path.replace(/:[^/]+/g, "x1"))?.key, k).toBe(k);
  }
});

test("only these leave no line", () => {
  expect(Object.keys(ACTIONS).filter((k) => ACTIONS[k] === NOT_RECORDED).sort()).toEqual([
    "POST /first-steps/begin", "POST /first-steps/layout-opened", "POST /open-window",
    "POST /settings/backups/open-folder", "POST /settings/guide", "POST /settings/theme",
    "POST /setup/open-token-folder", "PUT /settings/first-steps", "PUT /settings/setup-progress/:step",
  ]);
});

const nothing: RequestHandler = (_req, res) => { res.end(); };
/** A small app with one router at /api, built by `add`. */
function small(add: (api: Router, app: Express) => void) {
  const mini = express();
  const api = Router();
  add(api, mini);
  mini.use("/api", api);
  return survey(mini);
}
const sub = () => Router().post("/wishlist", nothing);

test.each([
  ["a PATCH route", small((api) => { api.patch("/wishlist/:id", nothing); }), "not a method the history knows: PATCH /wishlist/:id"],
  ["router.all()", small((api) => { api.all("/wishlist", nothing); }), "not a method the history knows: _ALL /wishlist"],
  ["a router mounted under /api/extra", small((_api, mini) => { mini.use("/api/extra", sub()); }), "a router is mounted somewhere other than /api"],
  ["a router nested under a path", small((api) => { api.post("/wishlist", nothing); api.use("/extra", sub()); }), "a router is mounted under a path inside /api"],
  ["the same action added twice", small((api) => { api.post("/wishlist", nothing); api.use(sub()); }), "added twice: POST /wishlist"],
])("%s is caught", (_name, found, problem) => {
  expect(found.problems).toContain(problem);
});
