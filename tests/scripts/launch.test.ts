// The Start menu launcher (scripts/launch.ps1): it starts the server with no window, keeps the
// server's output in a log, and says so plainly when the server does not start.
import { afterEach, expect, test } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const launchScript = resolve("scripts/launch.ps1");
const launcher = readFileSync(launchScript, "utf8");
const runBat = readFileSync(resolve("run.bat"), "utf8");

// The launcher, run.bat and taskkill exist only on Windows; the text checks run everywhere.
const onWindows = process.platform === "win32";

const cleanup: Array<() => void> = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); });
    s.on("error", fail);
  });
}

/** A temp base folder with a space in its name, like a OneDrive path. */
function tempBase(): string {
  const dir = mkdtempSync(join(tmpdir(), "skl launch "));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A stand-in for run.bat with the given lines. */
function fakeRunBat(dir: string, lines: string[]): string {
  const file = join(dir, "fake run.bat");
  writeFileSync(file, ["@echo off", ...lines, ""].join("\r\n"));
  return file;
}

/** Without these options the launcher would ignore them and start (or open) the real app. */
function assertTestOptions(): void {
  for (const name of ["Quiet", "Port", "RunBat", "LogBase", "StartWaitSeconds"]) {
    if (!new RegExp(`\\$${name}\\b`).test(launcher)) throw new Error(`launch.ps1 has no -${name}; not run, so the real app is left alone`);
  }
  if (!/^\s*param\s*\(/im.test(launcher)) throw new Error("launch.ps1 has no param block; not run");
}

function launch(args: { port: number; runBat: string; logBase: string; wait: number }) {
  assertTestOptions();
  const started = Date.now();
  const r = spawnSync("powershell", [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", launchScript,
    "-Quiet", "-Port", String(args.port), "-RunBat", args.runBat, "-LogBase", args.logBase,
    "-StartWaitSeconds", String(args.wait),
  ], { encoding: "utf8", timeout: 60_000 });
  const pid = Number(/started (\d+)/.exec(r.stdout)?.[1] ?? NaN);
  if (pid) cleanup.push(() => spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"]));
  return { out: r.stdout, status: r.status, pid, seconds: (Date.now() - started) / 1000 };
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("starts the server hidden and logs its output", () => {
  expect(launcher).toMatch(/-WindowStyle Hidden/);
  expect(launcher).not.toMatch(/-WindowStyle Minimized/);
});

test("run.bat does not pause when hidden", () => {
  expect(runBat).toMatch(/if not "%SKALLARY_HIDDEN%"=="1" pause/);
});

test.skipIf(!onWindows)("early exit shows the log", async () => {
  const base = tempBase();
  const r = launch({ port: await freePort(), runBat: fakeRunBat(base, ["echo boom-early", "exit /b 1"]), logBase: base, wait: 90 });
  expect(r.out).toContain("Skallary could not start.");
  expect(r.out).toContain("boom-early");
  expect(r.out).toContain("server.log");
  // Well under the 90-second wait: the launcher stops waiting once the server has exited.
  expect(r.seconds).toBeLessThan(45);
}, 120_000);

test.skipIf(!onWindows)("new install: creates the log folder", async () => {
  const base = tempBase();
  launch({ port: await freePort(), runBat: fakeRunBat(base, ["echo boom-early", "exit /b 1"]), logBase: base, wait: 30 });
  expect(existsSync(join(base, "skallary", "logs", "server.log"))).toBe(true);
}, 60_000);

test.skipIf(!onWindows)("old data folder keeps its logs there", async () => {
  const base = tempBase();
  mkdirSync(join(base, "finance"));
  writeFileSync(join(base, "finance", "finance.db"), "");
  launch({ port: await freePort(), runBat: fakeRunBat(base, ["echo boom-early", "exit /b 1"]), logBase: base, wait: 30 });
  expect(readFileSync(join(base, "finance", "logs", "server.log"), "utf8")).toContain("boom-early");
  expect(existsSync(join(base, "skallary"))).toBe(false);
}, 60_000);

test.skipIf(!onWindows)("no answer stops the process and reports", async () => {
  const base = tempBase();
  const r = launch({ port: await freePort(), runBat: fakeRunBat(base, ["echo boom-wait", "ping -n 30 127.0.0.1 >nul"]), logBase: base, wait: 3 });
  expect(r.out).toContain("Skallary could not start.");
  expect(r.out).toContain("boom-wait");
  expect(r.pid).toBeGreaterThan(0);
  expect(alive(r.pid)).toBe(false);
}, 60_000);

test.skipIf(!onWindows)("a second start while the first is still starting waits for it instead of failing", async () => {
  const base = tempBase();
  const port = await freePort();
  const code = `setTimeout(()=>require('http').createServer((q,r)=>r.end('{}')).listen(${port},'127.0.0.1'),5000)`;
  const bat = fakeRunBat(base, ["echo first-instance", `"${process.execPath}" -e "${code}"`]);
  const opts = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", launchScript, "-Quiet", "-Port", String(port), "-RunBat", bat, "-LogBase", base, "-StartWaitSeconds", "30"];
  assertTestOptions();
  const first = spawn("powershell", opts, { stdio: ["ignore", "pipe", "ignore"] });
  let firstOut = "";
  first.stdout.on("data", (d) => { firstOut += String(d); });
  const firstDone = new Promise<number | null>((ok) => first.on("exit", ok));
  // Wait until the first launcher has really started its server; a fixed delay fails on a busy machine.
  for (let i = 0; i < 100 && !/started \d+/.test(firstOut); i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 500));
  const second = spawnSync("powershell", opts, { encoding: "utf8", timeout: 60_000 });
  expect(await firstDone).toBe(0);
  const pid = Number(/started (\d+)/.exec(firstOut)?.[1] ?? NaN);
  if (pid) cleanup.push(() => spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"]));
  expect(second.stdout).not.toContain("could not start");
  expect(second.stdout).not.toMatch(/started \d+/);
  expect(second.status).toBe(0);
}, 90_000);

test.skipIf(!onWindows)("the message shows accented letters from the log as they are", async () => {
  const base = tempBase();
  const r = launch({ port: await freePort(), runBat: fakeRunBat(base, [`"${process.execPath}" -e "process.stderr.write('caf\\u00e9 failed\\n');process.exit(1)"`]), logBase: base, wait: 30 });
  expect(r.out).toContain("café failed");
}, 60_000);

test("waits two minutes by default for a slow first start", () => {
  expect(launcher).toMatch(/\[int\]\$StartWaitSeconds = 120/);
});

test.skipIf(!onWindows)("server answers: no message", async () => {
  const base = tempBase();
  const port = await freePort();
  const code = `require('http').createServer((q,r)=>r.end('{}')).listen(${port},'127.0.0.1')`;
  const r = launch({ port, runBat: fakeRunBat(base, ["echo serving", `"${process.execPath}" -e "${code}"`]), logBase: base, wait: 30 });
  expect(r.status).toBe(0);
  expect(r.out).not.toContain("could not start");
  expect(r.pid).toBeGreaterThan(0);
  expect(alive(r.pid)).toBe(true);
}, 60_000);

test.skipIf(!onWindows)("data that has moved: opens the new address and starts nothing", async () => {
  const base = tempBase();
  mkdirSync(join(base, "finance"), { recursive: true });
  writeFileSync(join(base, "finance", "moved-to.txt"), "https://money.example.net\n");
  const r = launch({ port: await freePort(), runBat: fakeRunBat(base, ["exit /b 9"]), logBase: base, wait: 5 });
  expect(r.out).toContain("would open https://money.example.net");
  expect(r.out).not.toContain("started");
  expect(r.status).toBe(0);
  expect(existsSync(join(base, "skallary"))).toBe(false);
});

test.skipIf(!onWindows)("a moved note that is not an address is refused, and starts nothing", async () => {
  const base = tempBase();
  mkdirSync(join(base, "finance"), { recursive: true });
  writeFileSync(join(base, "finance", "moved-to.txt"), 'https://money.example.net" --x');
  const r = launch({ port: await freePort(), runBat: fakeRunBat(base, ["exit /b 9"]), logBase: base, wait: 5 });
  expect(r.out).toContain("moved-to.txt");
  expect(r.out).not.toMatch(/would open|started/);
  expect(r.status).toBe(1);
});
