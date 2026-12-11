import { expect, test } from "vitest";
import { browserCommands } from "../../server/launch";
import { cleanLaunchBrowser } from "../../src/domain/setup-progress";

test("the browser setting picks the first browser tried, and a profile flag only when one is set", () => {
  expect(browserCommands({ browser: "chrome", profile: null }, "http://localhost:1", "win32")[0]).toEqual({ command: "cmd", args: ["/c", "start", "", "chrome", "--app=http://localhost:1"] });
  expect(browserCommands({ browser: "edge", profile: "Work" }, "u", "win32")[0].args).toContain("--profile-directory=Work");
  // Edge is started by its registered name through `start`, as the launcher script does, never by a bare spawn.
  expect(browserCommands({ browser: "edge", profile: null }, "u", "win32")[0]).toEqual({ command: "cmd", args: ["/c", "start", "", "msedge", "--app=u"] });
  expect(browserCommands(null, "u", "win32").some((c) => c.args.some((a) => a.startsWith("--profile-directory")))).toBe(false);
});

test("a saved profile is the first command only; the fallbacks and the default browser carry none", () => {
  const cmds = browserCommands({ browser: "edge", profile: "Work" }, "u", "win32");
  expect(cmds.slice(1).some((c) => c.args.some((a) => a.startsWith("--profile-directory")))).toBe(false);
  expect(browserCommands({ browser: "default", profile: "Work" }, "u", "win32")).toEqual([{ command: "cmd", args: ["/c", "start", "", "u"] }]);
});

test("a profile that could carry a command is refused when saved and never reaches the command line", () => {
  expect(typeof cleanLaunchBrowser({ browser: "edge", profile: "x&calc" })).toBe("string");
  expect(cleanLaunchBrowser({ browser: "edge", profile: "Profile 1" })).toEqual({ browser: "edge", profile: "Profile 1" });
  const cmds = browserCommands({ browser: "edge", profile: "x&calc" }, "u", "win32");
  expect(cmds.flatMap((c) => c.args).some((a) => a.includes("calc"))).toBe(false);
});

test("on a Mac the chosen browser opens by its name, then the other, then the default", () => {
  expect(browserCommands({ browser: "chrome", profile: "Work" }, "u", "darwin")).toEqual([
    { command: "open", args: ["-na", "Google Chrome", "--args", "--profile-directory=Work", "--app=u"] },
    { command: "open", args: ["-na", "Microsoft Edge", "--args", "--app=u"] },
    { command: "open", args: ["u"] },
  ]);
});
test("on Linux the browsers are started by their command names, and the last try is xdg-open", () => {
  expect(browserCommands(null, "u", "linux")).toEqual([
    { command: "microsoft-edge", args: ["--app=u"] },
    { command: "google-chrome", args: ["--app=u"] },
    { command: "xdg-open", args: ["u"] },
  ]);
  expect(browserCommands({ browser: "default", profile: "Work" }, "u", "linux")).toEqual([{ command: "xdg-open", args: ["u"] }]);
});
test("an unsafe profile name reaches no command line on any system", () => {
  for (const p of ["win32", "darwin", "linux"] as const) expect(browserCommands({ browser: "edge", profile: "x&calc" }, "u", p).flatMap(c => c.args).some(a => a.includes("calc"))).toBe(false);
});
