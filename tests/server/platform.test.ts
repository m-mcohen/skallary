import { afterEach, expect, test, vi } from "vitest";
import { EventEmitter } from "node:events";
import { openAppWindow } from "../../server/launch.js";
import { spawn } from "node:child_process";
import { openFolderCommand, openUrlCommand, openFolder, openSampleUrl, sampleStartFile } from "../../server/platform.js";
vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
const spaced = "/Users/sam/Library/Application Support/skallary";
test("a folder with a space reaches the opener as one argument, on every system", () => {
  expect(openFolderCommand(spaced, "darwin")).toEqual({ command: "open", args: [spaced] });
  expect(openFolderCommand(spaced, "linux")).toEqual({ command: "xdg-open", args: [spaced] });
  expect(openFolderCommand("C:/made up/skallary", "win32")).toEqual({ command: "explorer.exe", args: ["C:/made up/skallary"] });
});
test("an address opens in the system's own browser", () => {
  expect(openUrlCommand("u", "darwin")).toEqual({ command: "open", args: ["u"] });
  expect(openUrlCommand("u", "linux")).toEqual({ command: "xdg-open", args: ["u"] });
  expect(openUrlCommand("u", "win32")).toEqual({ command: "cmd", args: ["/c", "start", "", "u"] });
});
test.each(["win32", "darwin", "linux"] as const)("folder opening follows system success and failure signals on %s even with FINANCE_NO_OPEN", async platform => {
  vi.stubEnv("FINANCE_NO_OPEN", "1");
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  vi.mocked(spawn).mockReturnValue(child as ReturnType<typeof spawn>);
  const pending = openFolder(spaced, platform);
  expect(spawn).toHaveBeenCalledWith(openFolderCommand(spaced, platform).command, [spaced], { detached: true, stdio: "ignore" });
  child.emit("spawn"); child.emit("exit", 0);
  await expect(pending).resolves.toBeUndefined();
  const failed = openFolder(spaced, platform);
  child.emit("spawn"); child.emit("exit", 1);
  if (platform === "win32") await expect(failed).resolves.toBeUndefined();
  else await expect(failed).rejects.toThrow("the path is shown on this screen");
  const missing = openFolder(spaced, platform);
  child.emit("error", new Error("missing"));
  await expect(missing).rejects.toThrow("the path is shown on this screen");
  vi.mocked(spawn).mockImplementation(() => { throw new Error("missing"); });
  await expect(openFolder(spaced, platform)).rejects.toThrow("the path is shown on this screen");
});

test.each([null, { browser: "default" as const, profile: null }])("a later browser exit does not retry or warn: %s", setting => {
  vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("FINANCE_NO_OPEN", "");
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  vi.mocked(spawn).mockReturnValue(child as ReturnType<typeof spawn>);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  openAppWindow(4399, setting, "linux");
  child.emit("spawn"); child.emit("exit", 1);
  expect(spawn).toHaveBeenCalledTimes(1);
  expect(warning).not.toHaveBeenCalled();
  warning.mockRestore();
});

test("a headless Linux launch prints its address after every browser opener fails", async () => {
  vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("FINANCE_NO_OPEN", "");
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(spawn).mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    queueMicrotask(() => child.emit("error", new Error("not installed")));
    return child as ReturnType<typeof spawn>;
  });
  try {
    openAppWindow(4399, null, "linux");
    await vi.waitFor(() => expect(warning).toHaveBeenCalledWith("Could not auto-open a browser. Open http://127.0.0.1:4399 manually."));
    expect(vi.mocked(spawn).mock.calls.map(call => call[0])).toEqual(["microsoft-edge", "google-chrome", "xdg-open"]);
  } finally { warning.mockRestore(); }
});


test.each(["win32", "darwin", "linux"] as const)("the sample uses the system URL opener and reports non-zero exits on %s", async platform => {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  vi.mocked(spawn).mockReturnValue(child as ReturnType<typeof spawn>);
  const pending = openSampleUrl(platform);
  const command = openUrlCommand("http://127.0.0.1:4330", platform);
  expect(spawn).toHaveBeenCalledWith(command.command, command.args, { stdio: "ignore", windowsHide: true });
  child.emit("exit", 2);
  await expect(pending).rejects.toThrow("Open http://127.0.0.1:4330 in your browser.");
  expect(sampleStartFile(platform)).toBe(platform === "win32" ? "Start-Sample.cmd" : "start-sample.sh");
});
