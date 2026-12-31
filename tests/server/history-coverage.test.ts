// Every action that changes something has a sentence in the history, or is on the not recorded list.
import { afterAll, beforeAll, expect, test } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Express } from "express";
import { registeredRoutes, type ApiRoute } from "../../server/api/contract.js";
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

const key = (r: ApiRoute) => `${r.method} ${r.path}`;
const changing = () => registeredRoutes(app).filter((r) => r.method !== "GET").map(key).sort();

test("every changing action has a sentence or is on the not recorded list", () => {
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
