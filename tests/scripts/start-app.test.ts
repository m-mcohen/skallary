import { test, expect, vi } from "vitest";
import { startDecision, missingSetup, startApp, type AppStarter } from "../../scripts/start-app.js";
test("start when nothing answers, open a window when the app answers, refuse when the sample answers", () => {
  expect(startDecision({ answers: false })).toBe("start");
  expect(startDecision({ answers: true, sample: false })).toBe("open-window");
  expect(startDecision({ answers: true, sample: true })).toBe("sample-in-the-way");
});

test("the starter checks setup before probing, uses the chosen port, and only starts a quiet port", async () => {
  const io: AppStarter = { exists: () => true, probe: vi.fn().mockResolvedValue({ answers: false }), open: vi.fn(), start: vi.fn() };
  await startApp({ FINANCE_PORT: "4399" }, io);
  expect(io.probe).toHaveBeenCalledWith("http://127.0.0.1:4399");
  expect(io.start).toHaveBeenCalledOnce();
  expect(io.open).not.toHaveBeenCalled();
  vi.mocked(io.probe).mockClear();
  await expect(startApp({}, { ...io, exists: () => false })).rejects.toThrow("Run npm run setup");
  expect(io.probe).not.toHaveBeenCalled();
});

test("an answering app opens its own window and an answering sample is refused", async () => {
  const io: AppStarter = { exists: () => true, probe: vi.fn().mockResolvedValue({ answers: true, sample: false }), open: vi.fn(), start: vi.fn() };
  await startApp({}, io);
  expect(io.open).toHaveBeenCalledWith("http://127.0.0.1:4321");
  expect(io.start).not.toHaveBeenCalled();
  vi.mocked(io.probe).mockResolvedValue({ answers: true, sample: true });
  vi.mocked(io.open).mockClear();
  await expect(startApp({}, io)).rejects.toThrow("The sample app is answering");
  expect(io.open).not.toHaveBeenCalled();
  expect(io.start).not.toHaveBeenCalled();
});
test("a copy that was never set up is told what to run", () => {
  expect(missingSetup(() => false)).toBe("Run npm run setup in this folder before starting Skallary.");
  expect(missingSetup((p) => !p.includes("better-sqlite3"))).toBe("Run npm run setup in this folder before starting Skallary.");
  expect(missingSetup(() => true)).toBeNull();
});

test("importing the script starts nothing", async () => {
  vi.resetModules();
  vi.doMock("node:fs", async (original) => ({ ...await original<typeof import("node:fs")>(), existsSync: () => true }));
  const exit = vi.spyOn(process, "exit").mockImplementation(() => { throw new Error("unexpected exit"); });
  const request = vi.fn().mockReturnValue(new Promise(() => {}));
  vi.stubGlobal("fetch", request);
  try {
    await import("../../scripts/start-app.js");
    expect(exit).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.doUnmock("node:fs"); }
});
