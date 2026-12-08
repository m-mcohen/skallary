import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { freshAppDataBase } from "../src/data/data-folder.node.js";
import { openUrlCommand } from "../server/platform.js";
import { IDLE_STOP_MINUTES } from "../server/idleStop.js";
import { missingSetup } from "./start-app.js";

export type Mode = "walkthrough" | "filled";
export type Instance = "walkthrough" | "sample" | "other" | "none";
export type Step = "open" | "stop-walkthrough" | "build-filled" | "build-walkthrough" | "refuse-not-sample" | "refuse-filled-running";
export function parseSampleArgs(argv: string[]): { mode: Mode } | { error: string } {
  if (!argv.length) return { mode: "walkthrough" };
  if (argv.length === 1 && argv[0] === "--filled") return { mode: "filled" };
  const word = argv[0] === "--filled" ? argv[1] : argv[0];
  return { error: `Unknown option: ${word}. Use start-sample.sh for the walk-through, or start-sample.sh --filled for the filled sample.` };
}
export function nextStep(mode: Mode, instance: Instance): Step {
  if (instance === "other") return "refuse-not-sample";
  if (instance === "walkthrough") return "stop-walkthrough";
  if (instance === "sample") return mode === "filled" ? "open" : "refuse-filled-running";
  return mode === "filled" ? "build-filled" : "build-walkthrough";
}
export function instanceOf(body: unknown): Instance {
  if (!body || typeof body !== "object" || !("sample" in body) || body.sample !== true) return "other";
  return "walkthrough" in body && body.walkthrough === true ? "walkthrough" : "sample";
}
export function isOurServer(processLine: string): boolean {
  // A mention in another program's arguments is not evidence that it is Node.
  return /^(?:"[^"\n]*\/(?:node|nodejs)"|\S*\/(?:node|nodejs)|node|nodejs)\s/.test(processLine.trim())
    && /(?:^|\s)(?:\S*\/)?server\/index\.ts(?:\s|$)/.test(processLine);
}
export interface Remembered { pid: number; started: string }
export interface RunningProcess { command: string; started: string }
function validPid(word: string): boolean { return /^\d+$/.test(word) && Number.isSafeInteger(Number(word)) && Number(word) > 0; }
export function parsePidFile(text: string): Remembered | null {
  const lines = text.trim().split(/\r?\n/);
  return lines.length === 2 && validPid(lines[0]) && lines[1].trim()
    ? { pid: Number(lines[0]), started: lines[1].trim() } : null;
}
export function mayStop(remembered: Remembered | null, running: RunningProcess | null, portOwners: number[]): boolean {
  return !!remembered && !!running && running.started === remembered.started
    && isOurServer(running.command) && portOwners.includes(remembered.pid);
}
export function parsePortOwners(text: string): number[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(validPid).map(Number);
}
export type Run = (file: string, args: string[]) => { ok: boolean; out: string };
export function stopWalkthrough(run: Run, io: { pidFileText: string | null; kill: (pid: number) => void }): "foreign" | "stopping" {
  const remembered = parsePidFile(io.pidFileText ?? "");
  if (!remembered) return "foreign";
  const command = run("ps", ["-p", String(remembered.pid), "-o", "command="]);
  const started = run("ps", ["-p", String(remembered.pid), "-o", "lstart="]);
  const owners = run("lsof", ["-nP", "-iTCP:4330", "-sTCP:LISTEN", "-t"]);
  const running = command.ok && started.ok ? { command: command.out.trim(), started: started.out.trim() } : null;
  if (!mayStop(remembered, running, owners.ok ? parsePortOwners(owners.out) : [])) return "foreign";
  io.kill(remembered.pid);
  return "stopping";
}
type Env = Record<string, string | undefined>;
export function serverEnv(env: Env, sampleBase: string): Env {
  return { ...env, LOCALAPPDATA: sampleBase, FINANCE_PORT: "4330", FINANCE_NO_AUTOSYNC: "1", FINANCE_NO_OPEN: "1" };
}
export function commandsHint(sampleBase: string): string[] {
  const quoted = `'${sampleBase.replace(/'/g, "'\\''")}'`;
  return ["To run commands on the sample, from this folder:", `SKALLARY_SAMPLE=1 SKALLARY_SAMPLE_BASE=${quoted} ./skl help`];
}

const url = "http://127.0.0.1:4330";
// The sample runs with no window here; with no app tab open it stops by itself (server/idleStop.ts).
const closeTabs = `Close the sample's browser tabs. It stops by itself about ${IDLE_STOP_MINUTES} minutes after the last one closes. Then start this file again.`;
const couldNotStop = `A walk-through sample is running on port 4330, but this file did not start it, or it did not stop in time.\n${closeTabs}`;
export interface SampleStarter {
  exists: (path: string) => boolean;
  probe: () => Promise<Instance>;
  run: Run;
  read: (path: string) => string | null;
  write: (path: string, text: string) => void;
  remove: (path: string) => void;
  kill: (pid: number) => void;
  build: (args: string[], env: Env) => Promise<void>;
  launch: (env: Env) => Promise<{ pid: number; stop: () => void }>;
  open: (command: string, args: string[]) => Promise<void>;
  out: (line: string) => void;
  now: () => number;
  delay: (ms: number) => Promise<void>;
}
async function waitFor(io: SampleStarter, accept: (instance: Instance) => boolean, seconds: number): Promise<Instance> {
  const end = io.now() + seconds * 1000;
  do {
    const instance = await io.probe();
    if (accept(instance)) return instance;
    if (io.now() >= end) return instance;
    await io.delay(500);
  } while (true);
}
/** All system-dependent operations are supplied by the caller. */
export async function startSample(argv: string[], env: Env, platform: NodeJS.Platform, io: SampleStarter): Promise<void> {
  const options = parseSampleArgs(argv);
  if ("error" in options) throw new Error(options.error);
  const missing = missingSetup(io.exists);
  if (missing) throw new Error(missing);
  const root = freshAppDataBase(env, platform);
  const base = join(root, options.mode === "filled" ? "skallary-sample" : "skallary-walkthrough");
  const pidFile = join(root, "skallary-walkthrough", "walkthrough.pid");
  const step = nextStep(options.mode, await io.probe());
  if (step === "refuse-not-sample") throw new Error("Something other than the sample app answers on port 4330, so nothing was opened.\nClose it, then start this file again.");
  if (step === "refuse-filled-running") throw new Error(`The filled sample is running on port 4330, and this file did not start a walk-through there.\n${closeTabs}\nTo open the filled sample instead, run start-sample.sh --filled.`);
  if (step === "stop-walkthrough") {
    // The instance response above establishes that this port is a walk-through.
    if (stopWalkthrough(io.run, { pidFileText: io.read(pidFile), kill: io.kill }) !== "stopping") throw new Error(couldNotStop);
    io.remove(pidFile);
    if (await waitFor(io, (instance) => instance === "none", 10) !== "none") throw new Error(couldNotStop);
  }
  if (step !== "open") {
    // The builder appends the sample folder itself; do not give it the server's base.
    await io.build([options.mode === "filled" ? "--if-needed" : "--walkthrough"], { ...env, LOCALAPPDATA: root });
    const child = await io.launch(serverEnv(env, base));
    try {
      if (options.mode === "walkthrough") {
        const started = io.run("ps", ["-p", String(child.pid), "-o", "lstart="]);
        if (!started.ok || !started.out.trim()) throw new Error("The sample app could not be started.");
        io.write(pidFile, `${child.pid}\n${started.out.trim()}\n`);
      } else io.remove(pidFile);
      const instance = await waitFor(io, (value) => value !== "none", 30);
      const expected = options.mode === "filled" ? "sample" : "walkthrough";
      if (instance !== expected) {
        if (instance === "other") throw new Error(`The database in ${base} is not sample data, so nothing was opened.\nMove it out of that folder, then start this file again.`);
        throw new Error(`The sample app did not start. Run "node --import tsx server/index.ts" with LOCALAPPDATA set to\n${base} and FINANCE_PORT set to 4330 to see why.`);
      }
    } catch (error) { child.stop(); io.remove(pidFile); throw error; }
  }
  io.out(`Sample app: ${url}`);
  if (!env.FINANCE_NO_OPEN) {
    const command = openUrlCommand(url, platform);
    try { await io.open(command.command, command.args); }
    catch { io.out(`Open ${url} in your browser.`); }
  }
  for (const line of commandsHint(base)) io.out(line);
}

async function main(): Promise<void> {
  const run: Run = (file, args) => {
    const result = spawnSync(file, args, { encoding: "utf8" });
    return { ok: !result.error && result.status === 0, out: result.stdout ?? "" };
  };
  await startSample(process.argv.slice(2), process.env, process.platform, {
    exists: existsSync, run,
    probe: async () => {
      let response: Response;
      try { response = await fetch(`${url}/api/instance`, { signal: AbortSignal.timeout(2000) }); }
      catch { return "none"; }
      return response.ok ? instanceOf(await response.json().catch(() => null)) : "other";
    },
    read: (path) => { try { return readFileSync(path, "utf8"); } catch { return null; } },
    write: (path, text) => { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, text); },
    remove: (path) => { try { unlinkSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } },
    kill: (pid) => { process.kill(pid); },
    build: async (args, env) => {
      const result = spawnSync(process.execPath, ["--import", "tsx", "demo/build-sample-db.ts", ...args], { env, stdio: "inherit" });
      if (result.error || result.status !== 0) throw new Error("The sample data could not be built.");
    },
    launch: (env) => new Promise((accept, reject) => {
      const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], { env, detached: true, stdio: "ignore" });
      child.once("error", reject);
      child.once("spawn", () => { child.unref(); accept({ pid: child.pid!, stop: () => { child.kill(); } }); });
    }),
    open: (file, args) => new Promise((accept, reject) => {
      const child = spawn(file, args, { stdio: "ignore" });
      child.once("error", reject);
      child.once("exit", (code) => { if (code === 0) accept(); else reject(new Error("Browser opener failed")); });
    }),
    out: console.log, now: Date.now, delay: (ms) => new Promise((accept) => setTimeout(accept, ms)),
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
