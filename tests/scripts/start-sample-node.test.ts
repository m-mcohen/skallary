import { test, expect, vi } from "vitest";
import { join } from "node:path";
import { startSample, type SampleStarter } from "../../scripts/start-sample.js";
import { parseSampleArgs, nextStep, instanceOf, isOurServer, parsePidFile, parsePortOwners, mayStop, stopWalkthrough, serverEnv, commandsHint, type Run } from "../../scripts/start-sample.js";
test("the options", () => {
  expect(parseSampleArgs([])).toEqual({ mode: "walkthrough" });
  expect(parseSampleArgs(["--filled"])).toEqual({ mode: "filled" });
  expect(parseSampleArgs(["--other"])).toEqual({ error: "Unknown option: --other. Use start-sample.sh for the walk-through, or start-sample.sh --filled for the filled sample." });
});
test.each([
  ["filled", "sample", "open"], ["filled", "walkthrough", "stop-walkthrough"], ["filled", "none", "build-filled"], ["filled", "other", "refuse-not-sample"],
  ["walkthrough", "sample", "refuse-filled-running"], ["walkthrough", "walkthrough", "stop-walkthrough"], ["walkthrough", "none", "build-walkthrough"], ["walkthrough", "other", "refuse-not-sample"],
] as const)("%s start, with %s answering: %s", (mode, instance, step) => expect(nextStep(mode, instance)).toBe(step));
test("what answered on the port", () => {
  expect(instanceOf({ sample: true, walkthrough: true })).toBe("walkthrough");
  expect(instanceOf({ sample: true, walkthrough: false })).toBe("sample");
  expect(instanceOf({ sample: false })).toBe("other");
  expect(instanceOf("not json we know")).toBe("other");
});
test("only our own server is ever stopped", () => {
  expect(isOurServer("node --import tsx server/index.ts")).toBe(true);
  expect(isOurServer("/usr/bin/some-other-program --port 4330")).toBe(false);
  expect(isOurServer("")).toBe(false);
  expect(isOurServer("python server/index.ts")).toBe(false);
  expect(isOurServer("node server/index.ts.backup")).toBe(false);
  expect(isOurServer("/usr/bin/node --import tsx /made-up/server/index.ts")).toBe(true);
});
const mine = { pid: 4242, started: "Wed Dec  2 10:00:00 2026" };
const node = { command: "node --import tsx server/index.ts", started: "Wed Dec  2 10:00:00 2026" };
test("the remembered file is two lines: the number, then when it started", () => {
  expect(parsePidFile("4242\nWed Dec  2 10:00:00 2026\n")).toEqual(mine);
  expect(parsePidFile("4242")).toBeNull();
  expect(parsePidFile("abc\nWed Dec  2 10:00:00 2026")).toBeNull();
  expect(parsePidFile("")).toBeNull();
  expect(parsePidFile("0\nstart")).toBeNull();
  expect(parsePidFile("9007199254740992\nstart")).toBeNull();
  expect(parsePidFile("4242\nstart\nextra")).toBeNull();
});
test("the port's owners, one number a line", () => {
  expect(parsePortOwners("4242\n977\n")).toEqual([4242, 977]);
  expect(parsePortOwners("")).toEqual([]);
  expect(parsePortOwners("0\nword\n-1\n4242\n")).toEqual([4242]);
});

function starter(instances: string[] = ["none", "walkthrough"]): SampleStarter {
  let time = 0;
  const values = [...instances];
  return {
    exists: () => true, probe: vi.fn(async () => (values.length > 1 ? values.shift() : values[0]) as Awaited<ReturnType<SampleStarter["probe"]>>),
    run: vi.fn((file, args) => ({ ok: true, out: file === "lsof" ? "4242\n" : args.includes("lstart=") ? mine.started : node.command })),
    read: vi.fn(() => `4242\n${mine.started}\n`), write: vi.fn(), remove: vi.fn(), kill: vi.fn(),
    build: vi.fn(async () => {}), launch: vi.fn(async () => ({ pid: 4242, stop: vi.fn() })),
    open: vi.fn(async () => {}), out: vi.fn(), now: () => time, delay: vi.fn(async (ms) => { time += ms; }),
  };
}

test("both systems build in the data location, launch in the sample folder, and remember the walk-through", async () => {
  for (const [platform, root] of [["darwin", join("/invented/home", "Library", "Application Support")], ["linux", join("/invented/home", ".local", "share")]] as const) {
    const io = starter();
    await startSample([], { HOME: "/invented/home" }, platform, io);
    const base = join(root, "skallary-walkthrough");
    expect(io.build).toHaveBeenCalledWith(["--walkthrough"], { HOME: "/invented/home", LOCALAPPDATA: root });
    expect(io.launch).toHaveBeenCalledWith({ HOME: "/invented/home", LOCALAPPDATA: base, FINANCE_PORT: "4330", FINANCE_NO_OPEN: "1", FINANCE_NO_AUTOSYNC: "1" });
    expect(io.write).toHaveBeenCalledWith(join(base, "walkthrough.pid"), `4242\n${mine.started}\n`);
    expect(io.open).toHaveBeenCalledWith(platform === "darwin" ? "open" : "xdg-open", ["http://127.0.0.1:4330"]);
  }
});

test("a filled sample builds once or reopens, and a missing opener is a successful start with an address", async () => {
  for (const instances of [["none", "sample"], ["sample"]]) {
    const io = starter(instances);
    vi.mocked(io.open).mockRejectedValue(new Error("missing opener"));
    await expect(startSample(["--filled"], { LOCALAPPDATA: "invented" }, "linux", io)).resolves.toBeUndefined();
    expect(io.build).toHaveBeenCalledTimes(instances.length === 1 ? 0 : 1);
    if (instances.length !== 1) expect(io.build).toHaveBeenCalledWith(["--if-needed"], { LOCALAPPDATA: "invented" });
    expect(io.write).not.toHaveBeenCalled();
    expect(io.out).toHaveBeenCalledWith("Open http://127.0.0.1:4330 in your browser.");
    expect(io.out).toHaveBeenCalledWith(commandsHint(join("invented", "skallary-sample"))[1]);
  }
});

test("a caller can skip opening a browser and shell hints quote apostrophes safely", async () => {
  const io = starter(["sample"]);
  await startSample(["--filled"], { LOCALAPPDATA: "/invented", FINANCE_NO_OPEN: "1" }, "linux", io);
  expect(io.open).not.toHaveBeenCalled();
  expect(io.out).toHaveBeenCalledWith("Sample app: http://127.0.0.1:4330");
  expect(commandsHint("/sam's/sample")[1]).toBe("SKALLARY_SAMPLE=1 SKALLARY_SAMPLE_BASE='/sam'\\''s/sample' ./skl help");
});

test("refusals never build, launch, open, or stop another process", async () => {
  for (const instance of ["other", "sample", "walkthrough"]) {
    const io = starter([instance]);
    vi.mocked(io.read).mockReturnValue(null);
    await expect(startSample([], { LOCALAPPDATA: "/invented" }, "linux", io)).rejects.toThrow(instance === "other" ? "Something other" : instance === "sample" ? "The filled sample is running" : "but this file did not start it");
    for (const call of [io.build, io.launch, io.open, io.kill]) expect(call).not.toHaveBeenCalled();
  }
});

test("a refusal tells a Mac or Linux user how to stop the windowless sample, never to close a console window", async () => {
  for (const instance of ["sample", "walkthrough"]) {
    const io = starter([instance, instance]);
    vi.mocked(io.read).mockReturnValue(null);
    const refusal = await startSample([], { LOCALAPPDATA: "/invented" }, "linux", io).then(() => "", (e: Error) => e.message);
    expect(refusal).not.toMatch(/console window|minimized/);
    expect(refusal).toContain("Close the sample's browser tabs. It stops by itself about 10 minutes after the last one closes. Then start this file again.");
  }
});

test("a remembered walk-through stops before building, and a still-busy port prevents rebuilding", async () => {
  const io = starter(["walkthrough", "none", "sample"]);
  await startSample(["--filled"], { LOCALAPPDATA: "/invented" }, "linux", io);
  expect(io.kill).toHaveBeenCalledExactlyOnceWith(4242);
  expect(vi.mocked(io.kill).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(io.build).mock.invocationCallOrder[0]);
  const busy = starter(["walkthrough"]);
  await expect(startSample([], { LOCALAPPDATA: "/invented" }, "linux", busy)).rejects.toThrow("did not stop in time");
  expect(busy.kill).toHaveBeenCalledTimes(1);
  expect(busy.build).not.toHaveBeenCalled();
  expect(busy.delay).toHaveBeenCalledTimes(20);
});

test("a failed tool never authorizes stopping a process, even if it prints a matching answer", () => {
  for (const failed of ["command=", "lstart=", "lsof"]) {
    const io = starter();
    const run: Run = (file, args) => ({ ...io.run(file, args), ok: file !== failed && !args.includes(failed) });
    expect(stopWalkthrough(run, { pidFileText: `4242\n${mine.started}\n`, kill: io.kill })).toBe("foreign");
    expect(io.kill).not.toHaveBeenCalled();
  }
});

test("a wrong answer or startup timeout stops only the child just launched", async () => {
  for (const instance of ["other", "sample", "none"]) {
    const io = starter(["none", instance]);
    const stop = vi.fn();
    vi.mocked(io.launch).mockResolvedValue({ pid: 4242, stop });
    await expect(startSample([], { LOCALAPPDATA: "/invented" }, "linux", io)).rejects.toThrow(instance === "other" ? "not sample data" : "did not start");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(io.kill).not.toHaveBeenCalled();
    expect(io.remove).toHaveBeenCalledWith(join("/invented", "skallary-walkthrough", "walkthrough.pid"));
    expect(io.open).not.toHaveBeenCalled();
    if (instance === "none") expect(io.delay).toHaveBeenCalledTimes(60);
  }
});
test("the walk-through is stopped only when it is the very process that was started", () => {
  expect(mayStop(mine, node, [4242])).toBe(true);
  expect(mayStop(null, node, [4242])).toBe(false);                                             // nothing remembered
  expect(mayStop(mine, null, [4242])).toBe(false);                                             // that process is gone
  expect(mayStop(mine, { ...node, started: "Wed Dec  2 11:30:00 2026" }, [4242])).toBe(false); // the number was reused
  expect(mayStop(mine, { ...node, command: "/usr/bin/other --port 4330" }, [4242])).toBe(false);
  expect(mayStop(mine, node, [977])).toBe(false);                                              // another server owns the port
  expect(mayStop(mine, node, [])).toBe(false);                                                 // no lsof, so no proof
});
test("a server this launcher did not start is left running", () => {
  // Another Skallary server (number 977) is listening; the file remembers 4242, which is alive but not the listener.
  const killed: number[] = [];
  const run: Run = (file, args) =>
    file === "lsof" ? { ok: true, out: "977\n" }
    : args.includes("lstart=") ? { ok: true, out: "Wed Dec  2 10:00:00 2026\n" }
    : { ok: true, out: "node --import tsx server/index.ts\n" };
  expect(stopWalkthrough(run, { pidFileText: "4242\nWed Dec  2 10:00:00 2026\n", kill: (pid) => killed.push(pid) })).toBe("foreign");
  expect(killed).toEqual([]);
});
test("the remembered server, still the listener, is stopped", () => {
  const killed: number[] = [];
  const run: Run = (file, args) =>
    file === "lsof" ? { ok: true, out: "4242\n" }
    : args.includes("lstart=") ? { ok: true, out: "Wed Dec  2 10:00:00 2026\n" }
    : { ok: true, out: "node --import tsx server/index.ts\n" };
  expect(stopWalkthrough(run, { pidFileText: "4242\nWed Dec  2 10:00:00 2026\n", kill: (pid) => killed.push(pid) })).toBe("stopping");
  expect(killed).toEqual([4242]);
});
test("the sample server gets its own folder and port, and never syncs or opens a window itself", () => {
  expect(serverEnv({ PATH: "p", LOCALAPPDATA: "real" }, "sample-base")).toEqual({ PATH: "p", LOCALAPPDATA: "sample-base", FINANCE_PORT: "4330", FINANCE_NO_AUTOSYNC: "1", FINANCE_NO_OPEN: "1" });
});
test("the hint names the sample folder and the command", () => {
  expect(commandsHint("/made up/skallary-sample")).toEqual([
    "To run commands on the sample, from this folder:",
    "SKALLARY_SAMPLE=1 SKALLARY_SAMPLE_BASE='/made up/skallary-sample' ./skl help",
  ]);
});

test("importing the script starts nothing", async () => {
  vi.resetModules();
  vi.doMock("node:fs", async (original) => ({ ...await original<typeof import("node:fs")>(), existsSync: () => true }));
  const exit = vi.spyOn(process, "exit").mockImplementation(() => { throw new Error("unexpected exit"); });
  const request = vi.fn().mockReturnValue(new Promise(() => {}));
  vi.stubGlobal("fetch", request);
  try {
    await import("../../scripts/start-sample.js");
    expect(exit).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.doUnmock("node:fs"); }
});
