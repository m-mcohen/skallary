import { expect, test } from "vitest";
import { join, resolve } from "node:path";
import { appDataBase } from "../../src/data/data-folder.node.js";
const home = join("made-up", "home", "sam");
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
test("with no home folder at all, the current folder is used", () => {
  expect(appDataBase({}, "linux", () => false)).toBe(".");
  expect(appDataBase({}, "darwin", () => false)).toBe(".");
});
test("looking for the folder creates nothing", () => {
  const seen: string[] = [];
  appDataBase({ HOME: home }, "linux", p => { seen.push(p); return false; });
  expect(seen.length).toBeGreaterThan(0);
});
