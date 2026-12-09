import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { APP_USAGE } from "../../cli/app-verbs.js";
import { STABLE_COMMANDS } from "../../cli/contract.js";
import { API_VERSION, STABLE_ROUTES } from "../../server/api/contract.js";

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const helpCommands = APP_USAGE.split("\n").map(squash).filter(s => s.startsWith("skl "));
const doc = () => readFileSync(new URL("../../docs/api.md", import.meta.url), "utf8").replace(/\\\|/g, "|");

test("every stable command is still in skl help, with the same words", () => {
  for (const command of STABLE_COMMANDS) expect(helpCommands, command).toContain(command);
});
test("every command in skl help is in the contract", () => {
  for (const command of helpCommands) expect(STABLE_COMMANDS, command).toContain(command);
});
test("docs/api.md lists every stable route", () => {
  for (const { method, path } of STABLE_ROUTES) expect(doc()).toContain(`| \`${method} /api${path}\` |`);
});
test("docs/api.md lists every stable command", () => {
  for (const command of STABLE_COMMANDS) expect(doc()).toContain(`| \`${command}\` |`);
});
test("docs/api.md states the version the app reports", () => {
  expect(doc()).toContain(`API version ${API_VERSION} is reported as apiVersion by GET /api/instance.`);
});

test("the version rule covers field types and status codes", () => {
  expect(doc()).toContain("changes a field's type or a status code");
});


test("the guide has no stale stable route or command rows", () => {
  const rows = [...doc().matchAll(/^\| `((?:GET|POST|PUT|DELETE) \/api[^`]*|skl [^`]*)` \|/gm)].map(m => m[1]);
  const promised = [...STABLE_ROUTES.map(r => `${r.method} /api${r.path}`), ...STABLE_COMMANDS];
  expect(rows.sort()).toEqual(promised.sort());
});

test("the list commands that print JSON say so in skl help and the contract", () => {
  for (const c of ["features", "pages", "dashboard", "pack"]) expect(STABLE_COMMANDS).toContain(`skl ${c} list [--json]`);
});
