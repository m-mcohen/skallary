import { expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, linkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { assertCopyFolder } from "../../scripts/lib/copy-guard.js";

it("accepts only a separate folder containing a database", () => {
  const root = mkdtempSync(join(tmpdir(), "guard-"));
  const live = join(root, "live");
  mkdirSync(join(live, "finance"), { recursive: true });
  writeFileSync(join(live, "finance", "finance.db"), "");
  vi.stubEnv("LOCALAPPDATA", live);
  vi.spyOn(process, "exit").mockImplementation(() => { throw Error("refused"); });
  try {
    for (const path of [undefined, live, live + "/", live.toUpperCase(), relative(process.cwd(), live), root]) {
      expect(() => assertCopyFolder(path, "usage")).toThrow("refused");
      expect(process.exit).toHaveBeenLastCalledWith(2);
    }
    mkdirSync(join(root, "finance"));
    writeFileSync(join(root, "finance", "finance.db"), "");
    expect(assertCopyFolder(root, "usage")).toBe(root);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});

it("refuses the user's own local app data folder when LOCALAPPDATA points at a copy", () => {
  const root = mkdtempSync(join(tmpdir(), "guard-"));
  // The user's own data place: AppData/Local on Windows, the system's data place on a Mac or Linux.
  const local = join(root, "home", ...(process.platform === "win32" ? ["AppData", "Local"]
    : process.platform === "darwin" ? ["Library", "Application Support"] : [".local", "share"]));
  mkdirSync(join(local, "finance"), { recursive: true });
  writeFileSync(join(local, "finance", "finance.db"), "");
  vi.stubEnv("USERPROFILE", join(root, "home"));
  vi.stubEnv("HOME", join(root, "home"));
  vi.stubEnv("LOCALAPPDATA", join(root, "decoy"));
  vi.spyOn(process, "exit").mockImplementation(() => { throw Error("refused"); });
  try {
    for (const path of [local, local.toUpperCase()]) expect(() => assertCopyFolder(path, "usage")).toThrow("refused");
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});

it("refuses a hard link to the live database, but accepts an independent copy", () => {
  const root = mkdtempSync(join(tmpdir(), "guard-"));
  const live = join(root, "live");
  mkdirSync(join(live, "finance"), { recursive: true });
  writeFileSync(join(live, "finance", "finance.db"), "made-up");
  const linked = join(root, "linked");
  mkdirSync(join(linked, "finance"), { recursive: true });
  linkSync(join(live, "finance", "finance.db"), join(linked, "finance", "finance.db"));
  const copy = join(root, "copy");
  mkdirSync(join(copy, "finance"), { recursive: true });
  writeFileSync(join(copy, "finance", "finance.db"), "made-up");
  vi.stubEnv("LOCALAPPDATA", live);
  vi.spyOn(process, "exit").mockImplementation(() => { throw Error("refused"); });
  try {
    expect(() => assertCopyFolder(linked, "usage")).toThrow("refused");
    expect(assertCopyFolder(copy, "usage")).toBe(copy);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});

it("follows the app's folder rule in the copy and refuses a live database in either folder", () => {
  const root = mkdtempSync(join(tmpdir(), "guard-"));
  const live = join(root, "live");
  for (const folder of ["skallary", "finance"]) {
    mkdirSync(join(live, folder), { recursive: true });
    writeFileSync(join(live, folder, "finance.db"), "made-up");
  }
  // A link to the live skallary database, where the copy's rule picks it.
  const linkedNew = join(root, "linked-new");
  mkdirSync(join(linkedNew, "skallary"), { recursive: true });
  linkSync(join(live, "skallary", "finance.db"), join(linkedNew, "skallary", "finance.db"));
  // A link to the live finance database, under the new folder name.
  const linkedOld = join(root, "linked-old");
  mkdirSync(join(linkedOld, "skallary"), { recursive: true });
  linkSync(join(live, "finance", "finance.db"), join(linkedOld, "skallary", "finance.db"));
  const copy = join(root, "copy");
  mkdirSync(join(copy, "skallary"), { recursive: true });
  writeFileSync(join(copy, "skallary", "finance.db"), "made-up");
  const empty = join(root, "empty");
  mkdirSync(join(empty, "skallary"), { recursive: true });
  vi.stubEnv("LOCALAPPDATA", live);
  vi.spyOn(process, "exit").mockImplementation(() => { throw Error("refused"); });
  try {
    expect(() => assertCopyFolder(linkedNew, "usage")).toThrow("refused");
    expect(() => assertCopyFolder(linkedOld, "usage")).toThrow("refused");
    expect(() => assertCopyFolder(empty, "usage")).toThrow("refused");
    expect(assertCopyFolder(copy, "usage")).toBe(copy);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});

it.each(["Library/Application Support", ".local/share", "xdg"])("refuses live data in %s even when LOCALAPPDATA points elsewhere", suffix => {
  const root = mkdtempSync(join(tmpdir(), "guard-platform-"));
  const live = join(root, suffix);
  mkdirSync(join(live, "skallary"), { recursive: true });
  writeFileSync(join(live, "skallary", "finance.db"), "invented");
  vi.stubEnv("HOME", root); vi.stubEnv("USERPROFILE", root);
  vi.stubEnv("XDG_DATA_HOME", join(root, "xdg")); vi.stubEnv("LOCALAPPDATA", join(root, "decoy"));
  vi.spyOn(process, "exit").mockImplementation(() => { throw Error("refused"); });
  try { expect(() => assertCopyFolder(live, "usage", suffix === "Library/Application Support" ? "darwin" : "linux")).toThrow("refused"); }
  finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});
