import { afterEach, expect, test, vi } from "vitest";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
vi.mock("../../cli/sample-mode.js", () => ({ sampleMode: () => ({ port: "4330", base: "invented" }), assertSampleServer: vi.fn(async () => {}), assertSampleDb: vi.fn() }));
const argv = process.argv;
const exitCode = process.exitCode;
afterEach(() => { process.argv = argv; process.exitCode = exitCode; vi.restoreAllMocks(); vi.clearAllMocks(); vi.resetModules(); });
test.each(["missing", "failed", "success"])("--open-sample reports %s without starting a server", async result => {
  process.argv = [process.execPath, "cli/finance.ts", "--open-sample"];
  process.exitCode = 0;
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(spawn).mockImplementation(() => {
    const child = new EventEmitter();
    queueMicrotask(() => result === "missing" ? child.emit("error", new Error("missing")) : child.emit("exit", result === "success" ? 0 : 1));
    return child as ReturnType<typeof spawn>;
  });
  await import("../../cli/finance.js");
  expect(spawn).toHaveBeenCalledOnce();
  // Always the sample's own port, never the app's.
  expect(JSON.stringify(vi.mocked(spawn).mock.calls[0])).toContain("http://127.0.0.1:4330");
  expect(process.exitCode).toBe(result === "success" ? 0 : 1);
  if (result !== "success") expect(error).toHaveBeenCalledWith("Could not open the sample. Open http://127.0.0.1:4330 in your browser.");
});
