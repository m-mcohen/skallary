import { expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConnection } from "node:net";
import { sampleStartFile } from "../../server/platform.js";

function help(): string {
  const result = spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "help", "--port", "1"], { encoding: "utf8", env: { ...process.env, SKALLARY_SAMPLE: "0" } });
  return result.stdout + result.stderr;
}
test("help names skl, never finance", () => {
  const text = help();
  expect(text).toContain("skl accounts");
  expect(text).not.toContain("finance");
});
test("household Help that cannot be filtered shows every heading in order", () => {
  const headings = help().split(/\r?\n/).filter((line) => /^(Accounts|Budget|Recurring charges|Goals|Wish list|What-ifs|Forecast and runway|Bank)$/.test(line));
  expect(headings).toEqual(["Accounts", "Budget", "Recurring charges", "Goals", "Wish list", "What-ifs", "Forecast and runway", "Bank"]);
});
test("help has the Pages group with its four commands", () => {
  const text = help();
  expect(text).toMatch(/^Pages$/m);
  for (const line of ["skl pages list", "skl pages hide|show \"<page>\"", "skl pages order record|plan|model", "skl pages reset"]) expect(text).toContain(line);
});
test("no help line over 100 characters", () => {
  const lines = help().trim().split(/\r?\n/);
  expect(lines.every((line) => line.length <= 100)).toBe(true);
});
test("help has the Dashboard group with its commands", () => {
  const text = help();
  expect(text).toMatch(/^Dashboard$/m);
  for (const line of ["skl dashboard list", "skl dashboard hide|show \"<card>\"", "skl dashboard order sections", "skl dashboard reset"]) expect(text).toContain(line);
});
test("help has the First steps group with its commands", () => {
  const text = help();
  expect(text).toMatch(/^First steps$/m);
  for (const line of ["skl first-steps", "skl first-steps show|hide"]) expect(text).toContain(line);
});
test("help has the Starter packs group with its commands", () => {
  const text = help();
  expect(text).toMatch(/^Starter packs$/m);
  for (const line of ["skl pack list", "skl pack check <file>", "skl pack apply \"<pack>\" [--rules all|none]"]) expect(text).toContain(line);
});

// The sample's port (4330) is fixed in the CLI and cannot be pointed elsewhere, so this test can only
// run when nothing is listening there; with the sample open it is skipped instead of failing falsely.
const portBusy = (port: number) => new Promise<boolean>((done) => {
  const socket = createConnection({ port, host: "127.0.0.1" });
  socket.once("connect", () => { socket.destroy(); done(true); });
  socket.once("error", () => done(false));
});
const sampleOpen = await portBusy(4330);

test.skipIf(sampleOpen)("in the sample commands window, help with the sample closed passes on the refusal, with no stack trace", () => {
  // Only the sample's fixed port is asked; nothing answers there in tests.
  const result = spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "help"], { encoding: "utf8", env: { ...process.env, LOCALAPPDATA: mkdtempSync(join(tmpdir(), "skl-help-")), SKALLARY_SAMPLE: "1" } });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe(`The sample app is not running. Start it with ${sampleStartFile()}, then try again.`);
  expect(result.stdout).toBe("");
});
