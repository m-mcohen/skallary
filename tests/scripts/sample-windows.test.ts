// scripts/open-sample-windows.ps1: start-sample.cmd's helper that opens the sample in an app window
// of its own, and nothing else: the "Skallary Sample commands" window no longer opens with the sample.
// scripts/open-sample-commands.ps1: Sample-Commands.cmd's helper that opens that window when it is
// wanted, then brings it to the front.
// -Describe prints each step instead of taking it, so nothing opens here; that the window really
// comes to the front can only be checked by hand on Windows.
import { afterEach, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const helper = resolve("scripts/open-sample-windows.ps1");
const commandsHelper = resolve("scripts/open-sample-commands.ps1");
const onWindows = process.platform === "win32";
// The commands helper uses Windows Terminal when it is installed; machines without it (such as
// GitHub's Windows runners) get plain PowerShell, which the -NoTerminal test below covers.
const hasTerminal = onWindows && spawnSync("where", ["wt.exe"], { encoding: "utf8" }).status === 0;
const URL_4330 = "http://127.0.0.1:4330";
const cleanup: Array<() => void> = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });

/** A toy folder with stand-in browser files, in folders whose names have spaces. */
function toyBrowsers(...names: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), "toy browsers "));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return names.map((name) => {
    const folder = join(dir, `${name} Application`);
    mkdirSync(folder);
    const file = join(folder, `${name}.exe`);
    writeFileSync(file, "");
    return file;
  });
}
const ps = (file: string, args: string[]) => {
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file, ...args, "-Describe"], { encoding: "utf8" });
  return { code: r.status, lines: r.stdout.trimEnd().split(/\r?\n/) };
};
const describeRun = (browsers: string[]) => ps(helper, ["-Url", URL_4330, "-Browsers", browsers.join(";")]);
const describeCommands = (extra: string[] = []) =>
  ps(commandsHelper, ["-Repo", "C:\\Toy Projects\\skallary", "-Base", "C:\\Toy Data\\skallary-walkthrough", ...extra]);

test.skipIf(!onWindows)("starting the sample opens only the browser, as an app window on the sample's port", () => {
  const [edge] = toyBrowsers("msedge");
  const { code, lines } = describeRun([edge]);
  expect(code).toBe(0);
  expect(lines).toEqual([`start "${edge}" --app=${URL_4330} --new-window`]);
});

test("the start helper has no commands window in it at all", () => {
  const text = readFileSync(helper, "utf8");
  expect(text).not.toMatch(/'scripts\\sample-commands\.ps1'|wt\.exe|AppActivate/);
});

test.skipIf(!onWindows)("a missing browser is skipped for the next one", () => {
  const [chrome] = toyBrowsers("chrome");
  const { code, lines } = describeRun(["C:\\Toy Missing\\msedge.exe", chrome]);
  expect(code).toBe(0);
  expect(lines[0]).toBe(`start "${chrome}" --app=${URL_4330} --new-window`);
});

test.skipIf(!onWindows)("with no browser, it says how to open the sample, opens nothing else, and exits 1", () => {
  const { code, lines } = describeRun(["C:\\Toy Missing\\msedge.exe", "C:\\Toy Missing\\chrome.exe"]);
  expect(code).toBe(1);
  expect(lines).toEqual([`Could not open Edge or Chrome for the sample. Open a new browser window yourself, not a tab beside your own app, and go to ${URL_4330}.`]);
});

test.skipIf(!hasTerminal)("Sample-Commands opens the commands window in Windows Terminal, then brings it forward", () => {
  const { code, lines } = describeCommands();
  expect(code).toBe(0);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^start \S*wt\.exe --window new --title "Skallary Sample commands" --suppressApplicationTitle powershell -NoExit /);
  // Folders with spaces stay one argument each.
  expect(lines[0]).toContain('-File "C:\\Toy Projects\\skallary\\scripts\\sample-commands.ps1" -Repo "C:\\Toy Projects\\skallary" -Base "C:\\Toy Data\\skallary-walkthrough"');
  expect(lines[1]).toBe("activate Skallary Sample commands");
});

test.skipIf(!onWindows)("without Windows Terminal, the commands window is a PowerShell window", () => {
  const { lines } = describeCommands(["-NoTerminal"]);
  expect(lines[0]).toBe('start powershell -NoExit -NoProfile -ExecutionPolicy Bypass -File "C:\\Toy Projects\\skallary\\scripts\\sample-commands.ps1" -Repo "C:\\Toy Projects\\skallary" -Base "C:\\Toy Data\\skallary-walkthrough"');
  expect(lines[1]).toBe("activate Skallary Sample commands");
});

test("Sample-Commands.cmd asks which sample is running and opens the window for that sample's folder", () => {
  const outer = readFileSync(resolve("Sample-Commands.cmd"), "utf8");
  expect(outer).toMatch(/call "%~dp0scripts\\sample-commands\.cmd" %\*/);
  const launcher = readFileSync(resolve("scripts/sample-commands.cmd"), "utf8");
  expect(launcher).toContain('set "SAMPLE_URL=http://127.0.0.1:%SAMPLE_PORT%"');
  expect(launcher).toContain("/api/instance");
  expect(launcher).toContain('if "%INSTANCE%"=="walkthrough" set "SAMPLE_BASE=%LOCALAPPDATA%\\skallary-walkthrough"');
  expect(launcher).toContain('if "%INSTANCE%"=="sample" set "SAMPLE_BASE=%LOCALAPPDATA%\\skallary-sample"');
  expect(launcher).toContain("The sample is not running. Start it with Start-Sample.cmd, then run this file again.");
  expect(launcher).toMatch(/open-sample-commands\.ps1" -Repo "%CD%" -Base "%SAMPLE_BASE%"/);
});
