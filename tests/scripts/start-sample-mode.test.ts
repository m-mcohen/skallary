// tests/scripts/start-sample-mode.test.ts -- in the sample commands window (SKALLARY_SAMPLE=1),
// Start.cmd and skallary.cmd with no words never open the real app: they open the sample, as bare
// skl does. The start files run from a copy in the temp folder, beside stand-ins for the real app
// (run.bat) and the command line (cli\finance.cmd), so nothing real is started.
import { describe, expect, test } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

// These run Start.cmd and skallary.cmd through cmd.exe, so they run only on Windows. On a Mac or
// Linux, tests/scripts/shell-files.test.ts covers the same sample-mode rule for bin/skallary and skl.
describe.skipIf(process.platform !== "win32")("Windows start files in sample mode", () => {
function layout(): string {
  const dir = mkdtempSync(join(tmpdir(), "start-sample-mode-"));
  for (const f of ["Start.cmd", "skallary.cmd"]) copyFileSync(resolve(f), join(dir, f));
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "dist", "index.html"), "");
  mkdirSync(join(dir, "node_modules", "better-sqlite3"), { recursive: true });
  writeFileSync(join(dir, "node_modules", "better-sqlite3", "package.json"), "{}");
  writeFileSync(join(dir, "run.bat"), "@echo off\r\necho REAL APP\r\n");
  mkdirSync(join(dir, "cli"));
  writeFileSync(join(dir, "cli", "finance.cmd"), "@echo off\r\necho CLI %*\r\n");
  return dir;
}

function run(dir: string, file: string, sample: boolean) {
  const env = { ...process.env };
  if (sample) env.SKALLARY_SAMPLE = "1";
  else delete env.SKALLARY_SAMPLE;
  return spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/c", join(dir, file)], { encoding: "utf8", env, input: "" });
}

test("in sample mode, Start.cmd and skallary.cmd open the sample, never the real app", () => {
  const dir = layout();
  for (const file of ["Start.cmd", "skallary.cmd"]) {
    const r = run(dir, file, true);
    expect(r.stdout, file).toContain("CLI --open-sample");
    expect(r.stdout, file).not.toContain("REAL APP");
  }
});

test("without sample mode, Start.cmd and skallary.cmd open the real app as before", () => {
  const dir = layout();
  for (const file of ["Start.cmd", "skallary.cmd"]) {
    const r = run(dir, file, false);
    expect(r.stdout, file).toContain("REAL APP");
    expect(r.stdout, file).not.toContain("--open-sample");
  }
});
});
