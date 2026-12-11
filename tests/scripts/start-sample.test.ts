import { afterEach, expect, test } from "vitest";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const launcher = readFileSync(resolve("scripts/start-sample.cmd"), "utf8");
const outer = readFileSync(resolve("Start-Sample.cmd"), "utf8");
const stopScript = resolve("scripts/sample-stop-walkthrough.ps1");
const commandsScript = resolve("scripts/sample-commands.ps1");
// The tests that run PowerShell or cmd.exe test Windows-only files, so they run only on Windows.
// tests/scripts/start-sample-node.test.ts covers the same stop and start rules for start-sample.sh.
const onWindows = process.platform === "win32";
const ps = (args: string[]) => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", ...args], { encoding: "utf8" });

const cleanup: Array<() => void> = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); });
    s.on("error", fail);
  });
}

// A stand-in for the sample server: a node process answering /api/instance.
async function fakeServer(body: object): Promise<{ port: number; child: ChildProcess }> {
  const port = await freePort();
  const code = `require("http").createServer((q,r)=>{r.setHeader("content-type","application/json");r.end(${JSON.stringify(JSON.stringify(body))})}).listen(${port},"127.0.0.1")`;
  const child = spawn(process.execPath, ["-e", code], { stdio: "ignore" });
  cleanup.push(() => { try { child.kill(); } catch { /* already gone */ } });
  for (let i = 0; i < 50; i++) {
    try { await fetch(`http://127.0.0.1:${port}/api/instance`); return { port, child }; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error("fake server did not start");
}

/** What the launcher remembers: the PID and the process's start time (UTC ticks). */
const remembered = (pid: number) => {
  const ticks = ps(["-Command", `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().Ticks`]).stdout.trim();
  expect(ticks).toMatch(/^\d+$/);
  return `${pid} ${ticks}`;
};

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("walk-through start rebuilds with --walkthrough", () => {
  expect(launcher).toMatch(/node --import tsx demo\\build-sample-db\.ts --walkthrough/);
  expect(launcher).toMatch(/set "MODE=walkthrough"/);
  // The walk-through is the default; only --filled changes it.
  expect(launcher).toMatch(/if \/i "%~1"=="--filled"[\s\S]{0,40}set "MODE=filled"/);
  // After the walk-through build the helper opens the browser window only; Sample-Commands.cmd opens
  // the commands window when it is wanted.
  expect(launcher).toMatch(/powershell [^\r\n]*open-sample-windows\.ps1" -Url "%SAMPLE_URL%" \|\| goto :fail/);
  // It waits for the server to say it is a walk-through before opening anything.
  expect(launcher).toMatch(/if "%MODE%"=="walkthrough" if "%INSTANCE%"=="walkthrough" goto :open/);
  expect(outer).toMatch(/start-sample\.cmd" %\*/);
});

test("--filled keeps build-once", () => {
  const filled = launcher.slice(launcher.indexOf("\n:build_filled"), launcher.indexOf("\n:build_walkthrough"));
  // The builder keeps a filled sample and replaces only a walk-through left in its folder.
  expect(filled).toMatch(/node --import tsx demo\\build-sample-db\.ts --if-needed \|\|/);
  expect(filled).not.toMatch(/--walkthrough/);
  // Only the walk-through build passes the flag.
  const outsideWalk = launcher.replace(/\n:build_walkthrough[\s\S]*?\n:start_server/, "");
  expect(outsideWalk.match(/build-sample-db\.ts --walkthrough/g)).toBeNull();
  // A filled start reopens a running filled sample, and replaces a running walk-through it started.
  expect(launcher).toMatch(/if "%MODE%"=="filled" \(\r?\n[^\n]*\r?\n\s*if "%INSTANCE%"=="sample" goto :open\r?\n\s*if "%INSTANCE%"=="walkthrough" goto :stop_walkthrough/);
});

test("the walk-through and the filled sample live in separate folders", () => {
  expect(launcher).toContain('set "FILLED_BASE=%LOCALAPPDATA%\\skallary-sample"');
  expect(launcher).toContain('set "WALK_BASE=%LOCALAPPDATA%\\skallary-walkthrough"');
  // The commands window is told which folder the running sample uses (by Sample-Commands.cmd).
  expect(readFileSync(resolve("scripts/sample-commands.cmd"), "utf8")).toMatch(/open-sample-commands\.ps1" -Repo "%CD%" -Base "%SAMPLE_BASE%"/);
  const text = readFileSync(commandsScript, "utf8");
  expect(text).toMatch(/\$env:SKALLARY_SAMPLE_BASE = \$Base/);
});

test("the sample opens on its fixed port, never as a plain tab, and the commands window does not open with it", () => {
  expect(launcher).toContain('set "SAMPLE_PORT=4330"');
  expect(launcher).toContain('set "SAMPLE_URL=http://127.0.0.1:%SAMPLE_PORT%"');
  const open = launcher.slice(launcher.indexOf("\n:open"), launcher.indexOf("\n:not_sample"));
  // No bare start of the URL, which opens a tab in whatever browser window is in front.
  expect(open).not.toMatch(/^start /m);
  expect(open).toMatch(/^powershell [^\r\n]*open-sample-windows\.ps1/m);
  // The server is still started with the sample's own folder and port only.
  expect(launcher).toMatch(/\$env:LOCALAPPDATA = '%SAMPLE_BASE%'; \$env:FINANCE_PORT = '%SAMPLE_PORT%'/);
});

test("the commands window ends by saying to type claude", () => {
  const text = readFileSync(commandsScript, "utf8");
  expect(text.trimEnd().split(/\r?\n/).at(-1)).toBe("Write-Host 'Type claude to begin.'");
});

test("something that is not the sample is still refused", () => {
  expect(launcher).toMatch(/if "%INSTANCE%"=="other" goto :not_sample/);
  expect(launcher).toMatch(/Something other than the sample app answers on port/);
});

test("stops only the remembered PID", () => {
  expect(launcher).toContain('set "PID_FILE=%WALK_BASE%\\walkthrough.pid"');
  // The PID with its start time, so a PID Windows has reused for another program is never stopped.
  expect(launcher).toMatch(/>"%PID_FILE%" echo %SERVER_PID% %SERVER_START%/);
  // The old server is stopped through the helper, never by port or by image name.
  expect(launcher).toMatch(/sample-stop-walkthrough\.ps1" -Port %SAMPLE_PORT% -PidFile "%PID_FILE%"/);
  expect(launcher).not.toMatch(/taskkill[^\r\n]*\/IM/i);
  expect(launcher.match(/taskkill/gi)!.length).toBe(1);
  const stopLine = launcher.split(/\r?\n/).find((l) => /taskkill/i.test(l))!;
  expect(stopLine).toContain("/PID %SERVER_PID%");
});

test.skipIf(!onWindows)("the stop helper stops the remembered walk-through server and waits for the port", async () => {
  const dir = mkdtempSync(join(tmpdir(), "toy-sample-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const { port, child } = await fakeServer({ sample: true, walkthrough: true });
  const pidFile = join(dir, "walkthrough.pid");
  writeFileSync(pidFile, remembered(child.pid!));
  const r = ps(["-File", stopScript, "-Port", String(port), "-PidFile", pidFile]);
  expect(r.stdout.trim()).toBe("stopped");
  expect(alive(child.pid!)).toBe(false);
  expect(existsSync(pidFile)).toBe(false);
});

test.skipIf(!onWindows)("the stop helper leaves a walk-through it did not start alone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "toy-sample-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const { port, child } = await fakeServer({ sample: true, walkthrough: true });
  // No remembered PID.
  expect(ps(["-File", stopScript, "-Port", String(port), "-PidFile", join(dir, "none.pid")]).stdout.trim()).toBe("foreign");
  // A remembered PID that is some other program (this test runner is node, so use cmd).
  const other = spawn("cmd.exe", ["/c", "ping -n 30 127.0.0.1 >nul"], { stdio: "ignore" });
  cleanup.push(() => { try { other.kill(); } catch { /* gone */ } });
  const pidFile = join(dir, "other.pid");
  writeFileSync(pidFile, String(other.pid));
  expect(ps(["-File", stopScript, "-Port", String(port), "-PidFile", pidFile]).stdout.trim()).toBe("foreign");
  expect(alive(child.pid!)).toBe(true);
  expect(alive(other.pid!)).toBe(true);
});

test.skipIf(!onWindows)("the stop helper refuses a remembered PID whose start time differs (a reused PID)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "toy-sample-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const { port, child } = await fakeServer({ sample: true, walkthrough: true });
  const pidFile = join(dir, "walkthrough.pid");
  const [pid, ticks] = remembered(child.pid!).split(" ");
  writeFileSync(pidFile, `${pid} ${BigInt(ticks) - 10_000_000n}`);
  expect(ps(["-File", stopScript, "-Port", String(port), "-PidFile", pidFile]).stdout.trim()).toBe("foreign");
  // The older form, a PID alone, is refused too.
  writeFileSync(pidFile, pid);
  expect(ps(["-File", stopScript, "-Port", String(port), "-PidFile", pidFile]).stdout.trim()).toBe("foreign");
  expect(alive(child.pid!)).toBe(true);
});

test.skipIf(!onWindows)("the stop helper refuses a remembered node process that does not own the port", async () => {
  const dir = mkdtempSync(join(tmpdir(), "toy-sample-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const { port, child } = await fakeServer({ sample: true, walkthrough: true });
  const idle = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });
  cleanup.push(() => { try { idle.kill(); } catch { /* gone */ } });
  await new Promise((r) => setTimeout(r, 300));
  const pidFile = join(dir, "walkthrough.pid");
  writeFileSync(pidFile, remembered(idle.pid!));
  expect(ps(["-File", stopScript, "-Port", String(port), "-PidFile", pidFile]).stdout.trim()).toBe("foreign");
  expect(alive(child.pid!)).toBe(true);
  expect(alive(idle.pid!)).toBe(true);
});

test.skipIf(!onWindows)("the stop helper leaves a server that is not a walk-through alone, even with a matching PID", async () => {
  const dir = mkdtempSync(join(tmpdir(), "toy-sample-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const { port, child } = await fakeServer({ sample: true, walkthrough: false });
  const pidFile = join(dir, "walkthrough.pid");
  writeFileSync(pidFile, String(child.pid));
  expect(ps(["-File", stopScript, "-Port", String(port), "-PidFile", pidFile]).stdout.trim()).toBe("foreign");
  expect(alive(child.pid!)).toBe(true);
});

test.skipIf(!onWindows)("the stop helper says none when nothing answers", async () => {
  const port = await freePort();
  expect(ps(["-File", stopScript, "-Port", String(port), "-PidFile", join(tmpdir(), "toy-no-such.pid")]).stdout.trim()).toBe("none");
});

test.skipIf(!onWindows)("commands window sets SKALLARY_SAMPLE and PATH", () => {
  const text = readFileSync(commandsScript, "utf8");
  expect(text).toContain("'Skallary Sample commands'");
  expect(text).toMatch(/\$env:SKALLARY_SAMPLE = '1'/);
  expect(text).toMatch(/\$env:PATH = "\$Repo;\$env:PATH"/);
  expect(text).toMatch(/& skl help/);
  // Run it for real against a toy repo folder holding a stand-in skl.cmd.
  const repo = mkdtempSync(join(tmpdir(), "toy-repo-"));
  cleanup.push(() => rmSync(repo, { recursive: true, force: true }));
  // The stand-in proves where it ran by finding a file only the toy repo holds, because
  // Windows can spell one folder two ways (C:\Users\RUNNER~1 and C:\Users\runneradmin).
  writeFileSync(join(repo, "toy-repo-marker.txt"), "");
  writeFileSync(
    join(repo, "skl.cmd"),
    "@echo off\r\nif exist toy-repo-marker.txt (set WHERE=repo) else (set WHERE=elsewhere)\r\necho SAMPLE=%SKALLARY_SAMPLE% ARGS=%* IN=%WHERE%\r\n",
  );
  const r = ps(["-File", commandsScript, "-Repo", repo]);
  expect(r.status).toBe(0);
  expect(r.stdout).toContain("SAMPLE=1 ARGS=help IN=repo");
  expect(r.stdout.match(/ARGS=help/g)!.length).toBe(1);
});

test("start files always check out with Windows line endings", () => {
  const rules = readFileSync(resolve(".gitattributes"), "utf8").split(/\r?\n/).map((l) => l.trim());
  expect(rules).toContain("*.cmd text eol=crlf");
  // The hooks keep their own rule.
  expect(rules).toContain(".githooks/* text eol=lf");
});

// Runs the Windows launcher in cmd.exe; tests/scripts/shell-files.test.ts covers start-sample.sh.
test.skipIf(!onWindows)("--filled still finds the app's folder (shift does not move the launcher's own folder)", () => {
  // A copy of the launcher in a toy app folder whose version check says where it ran, then stops.
  const app = mkdtempSync(join(tmpdir(), "toy-app-"));
  cleanup.push(() => rmSync(app, { recursive: true, force: true }));
  mkdirSync(join(app, "scripts"));
  writeFileSync(join(app, "scripts", "start-sample.cmd"), launcher);
  writeFileSync(join(app, "scripts", "check-node.cjs"), "console.log('CHECKED IN ' + process.cwd()); process.exit(1);\n");
  const elsewhere = mkdtempSync(join(tmpdir(), "toy-cwd-"));
  cleanup.push(() => rmSync(elsewhere, { recursive: true, force: true }));
  for (const args of [[], ["--filled"]]) {
    const r = spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/c", join(app, "scripts", "start-sample.cmd"), ...args], { cwd: elsewhere, encoding: "utf8", input: "" });
    expect(r.stdout, args.join(" ") || "(no option)").toContain("CHECKED IN " + app);
  }
});
