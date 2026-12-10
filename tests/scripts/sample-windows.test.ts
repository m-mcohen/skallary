// scripts/open-sample-windows.ps1: start-sample.cmd's helper that opens the sample in an app window
// of its own, then the "Skallary Sample commands" window, then brings that window to the front.
// -Describe prints each step instead of taking it, so nothing opens here; that the window really
// comes to the front can only be checked by hand on Windows.
import { afterEach, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const helper = resolve("scripts/open-sample-windows.ps1");
const onWindows = process.platform === "win32";
// The helper uses Windows Terminal when it is installed; machines without it (such as GitHub's
// Windows runners) get plain PowerShell, which the -NoTerminal test below covers.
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
const describeRun = (browsers: string[], extra: string[] = []) => {
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", helper,
    "-Repo", "C:\\Toy Projects\\skallary", "-Base", "C:\\Toy Data\\skallary-walkthrough", "-Url", URL_4330,
    "-Browsers", browsers.join(";"), "-Describe", ...extra], { encoding: "utf8" });
  return { code: r.status, lines: r.stdout.trimEnd().split(/\r?\n/) };
};

test.skipIf(!hasTerminal)("opens the browser as an app window on the sample's port, then the commands window, then brings it forward", () => {
  const [edge] = toyBrowsers("msedge");
  const { code, lines } = describeRun([edge]);
  expect(code).toBe(0);
  expect(lines).toHaveLength(3);
  expect(lines[0]).toBe(`start "${edge}" --app=${URL_4330} --new-window`);
  expect(lines[1]).toMatch(/^start \S*wt\.exe --window new --title "Skallary Sample commands" --suppressApplicationTitle powershell -NoExit /);
  // Folders with spaces stay one argument each.
  expect(lines[1]).toContain('-File "C:\\Toy Projects\\skallary\\scripts\\sample-commands.ps1" -Repo "C:\\Toy Projects\\skallary" -Base "C:\\Toy Data\\skallary-walkthrough"');
  expect(lines[2]).toBe("activate Skallary Sample commands");
});

test.skipIf(!onWindows)("a missing browser is skipped for the next one", () => {
  const [chrome] = toyBrowsers("chrome");
  const { code, lines } = describeRun(["C:\\Toy Missing\\msedge.exe", chrome]);
  expect(code).toBe(0);
  expect(lines[0]).toBe(`start "${chrome}" --app=${URL_4330} --new-window`);
});

test.skipIf(!onWindows)("with no browser, it says how to open the sample, still opens the commands window, and exits 1", () => {
  const { code, lines } = describeRun(["C:\\Toy Missing\\msedge.exe", "C:\\Toy Missing\\chrome.exe"]);
  expect(code).toBe(1);
  expect(lines[0]).toBe(`Could not open Edge or Chrome for the sample. Open a new browser window yourself, not a tab beside your own app, and go to ${URL_4330}.`);
  expect(lines.some((l) => l.startsWith("start ") && l.includes("--app="))).toBe(false);
  expect(lines[1]).toMatch(/sample-commands\.ps1/);
  expect(lines[2]).toBe("activate Skallary Sample commands");
});

test.skipIf(!onWindows)("without Windows Terminal, the commands window is a PowerShell window", () => {
  const [edge] = toyBrowsers("msedge");
  const { lines } = describeRun([edge], ["-NoTerminal"]);
  expect(lines[1]).toBe('start powershell -NoExit -NoProfile -ExecutionPolicy Bypass -File "C:\\Toy Projects\\skallary\\scripts\\sample-commands.ps1" -Repo "C:\\Toy Projects\\skallary" -Base "C:\\Toy Data\\skallary-walkthrough"');
  expect(lines[2]).toBe("activate Skallary Sample commands");
});
