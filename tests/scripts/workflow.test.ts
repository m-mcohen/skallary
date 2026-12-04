// tests/scripts/workflow.test.ts -- the automated runs on GitHub (.github/workflows/tests.yml).
// GitHub runs the file only after a push, so these checks read it as text: it installs, type
// checks and tests on all three systems with Node 22, reads the code only, and holds no secrets,
// deploy or publish step. No YAML library is installed, so the layout is checked by hand.
import { expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const file = resolve(".github/workflows/tests.yml");
const text = () => readFileSync(file, "utf8");
/** The file without its comment lines, which may name what it does not do. */
const steps = () => text().split(/\r?\n/).filter((line) => !line.trim().startsWith("#")).join("\n");

test("the workflow installs, type checks and tests on Windows, Mac and Linux with Node 22", () => {
  expect(existsSync(file)).toBe(true);
  for (const part of [
    "windows-latest", "macos-latest", "ubuntu-latest", "node-version: 22",
    "NODE_OPTIONS: --no-experimental-webstorage", "run: npm ci", "run: npm run typecheck", "run: npm test",
    "pull_request:", "branches: [main]", "contents: read", "fail-fast: false",
  ]) expect(steps(), part).toContain(part);
});

test("the workflow reads the code only: no secrets, no outside pull request code, nothing published", () => {
  for (const part of ["secrets.", "pull_request_target", "workflow_run", "npm publish", "deploy", "gh release", "write"]) {
    expect(steps().toLowerCase(), part).not.toContain(part);
  }
  expect(steps()).toContain("persist-credentials: false");
});

test("the workflow's layout is plain YAML: spaces only, two at a time, and the four top-level keys", () => {
  const lines = steps().split("\n").filter((line) => line.trim() !== "");
  for (const line of lines) {
    expect(line, line).not.toMatch(/\t/);
    expect((line.match(/^ */)?.[0].length ?? 0) % 2, line).toBe(0);
  }
  expect(lines.filter((line) => /^\S/.test(line)).map((line) => line.split(":")[0])).toEqual(["name", "on", "permissions", "jobs"]);
});
