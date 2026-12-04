import { expect, test } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appDataBase, sampleBuildBase } from "../../src/data/data-folder.node.js";
const home = resolve("made-up", "home", "sam");
test("a new Mac install uses Application Support", () => {
  expect(appDataBase({ HOME: home }, "darwin", () => false)).toBe(join(home, "Library", "Application Support"));
});
test("a new Linux install uses .local/share, or XDG_DATA_HOME when it is a full path", () => {
  expect(appDataBase({ HOME: home }, "linux", () => false)).toBe(join(home, ".local", "share"));
  const xdg = resolve("made-up-xdg");
  expect(appDataBase({ HOME: home, XDG_DATA_HOME: xdg }, "linux", () => false)).toBe(xdg);
  expect(appDataBase({ HOME: home, XDG_DATA_HOME: "relative/place" }, "linux", () => false)).toBe(join(home, ".local", "share"));
});
test.each(["skallary", "finance"])("a database already in $HOME/%s keeps being used on a Mac and on Linux", folder => {
  const only = (p: string) => p === join(home, folder, "finance.db");
  expect(appDataBase({ HOME: home }, "darwin", only)).toBe(home);
  expect(appDataBase({ HOME: home }, "linux", only)).toBe(home);
});
test("a database in the new place wins over one left in $HOME", () => {
  expect(appDataBase({ HOME: home }, "darwin", () => true)).toBe(join(home, "Library", "Application Support"));
});
test("LOCALAPPDATA wins on every system, and Windows is as it was", () => {
  expect(appDataBase({ HOME: home, LOCALAPPDATA: "set-by-a-test" }, "linux", () => true)).toBe("set-by-a-test");
  expect(appDataBase({ LOCALAPPDATA: "C:/invented" }, "win32", () => false)).toBe("C:/invented");
  expect(appDataBase({ HOME: home }, "win32", () => true)).toBe(home);
});
test.each(["linux", "darwin", "win32"] as const)("no usable home refuses on %s", platform => {
  for (const HOME of [undefined, "", ".", "~", "relative/home"]) expect(() => appDataBase({ HOME }, platform, () => false)).toThrow("home folder");
});

test.each(["darwin", "linux"] as const)("real folder discovery on %s keeps legacy data and creates nothing", platform => {
  const home = mkdtempSync(join(tmpdir(), "skl-folders-"));
  const env = { HOME: home };
  const fresh = platform === "darwin" ? join(home, "Library", "Application Support") : join(home, ".local", "share");
  expect(appDataBase(env, platform)).toBe(fresh);
  expect(readdirSync(home)).toEqual([]);
  mkdirSync(join(home, "finance")); writeFileSync(join(home, "finance", "finance.db"), "invented");
  expect(appDataBase(env, platform)).toBe(home);
  mkdirSync(join(fresh, "skallary"), { recursive: true }); writeFileSync(join(fresh, "skallary", "finance.db"), "invented");
  expect(appDataBase(env, platform)).toBe(fresh);
});


test.each(["win32", "darwin", "linux"] as const)("the sample builder treats an empty LOCALAPPDATA as missing on %s", platform => {
  const without = sampleBuildBase({ HOME: home }, platform);
  expect(sampleBuildBase({ HOME: home, LOCALAPPDATA: "" }, platform)).toBe(without);
  expect(without).toBe(platform === "win32" ? undefined : join(home, ...(platform === "darwin" ? ["Library", "Application Support"] : [".local", "share"])));
});
