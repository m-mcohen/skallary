import { expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { compareSnapshots } from "../../scripts/figures-compare.js";

const a = { today: "2026-03-01", cases: { "budget-2026": { "line-2/m03": 100, other: 200 }, forecast: { net: 300 } } };
it("counts equal figures and identifies changed and missing figures", () => {
  expect(compareSnapshots(a, a)).toEqual({ same: 3, changed: [], onlyInA: [], onlyInB: [], labelChanges: [] });
  const b = { ...a, cases: { "budget-2026": { ...a.cases["budget-2026"], "line-2/m03": 101 } } };
  expect(compareSnapshots(a, b)).toEqual({ same: 1, changed: ["budget-2026/line-2/m03"], onlyInA: ["forecast/net"], onlyInB: [], labelChanges: [] });
});
it("allows only listed differences at the command line", () => {
  const dir = mkdtempSync(join(tmpdir(), "compare-"));
  try {
    const files = ["a", "b", "allow"].map(name => join(dir, name));
    writeFileSync(files[0], JSON.stringify(a));
    writeFileSync(files[1], JSON.stringify({ ...a, cases: { "budget-2026": a.cases["budget-2026"] } }));
    writeFileSync(files[2], "forecast/net\n");
    const run = (args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/figures-compare.ts", ...args]).status;
    expect(run(files.slice(0, 2))).toBe(1);
    expect(run([...files.slice(0, 2), "--allow", files[2]])).toBe(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const labelled = (labels: string[], amount = 100) => ({ today: "2026-03-01", cases: { "budget-2026": { "line-2/m03": amount } }, labels: { "budget-2026": labels } });
it("accepts a category rename only through an explicit mapping", () => {
  const before = labelled(["Groceries", "Gas", "Toy blocks"]);
  const after = labelled(["Groceries", "Gasoline", "Toy blocks"]);
  expect(compareSnapshots(before, after).labelChanges).toEqual(["labels/budget-2026/2: Gas -> Gasoline"]);
  expect(compareSnapshots(before, after, { Gas: "Gasoline" })).toMatchObject({ same: 1, changed: [], labelChanges: [] });
  // A mapping does not excuse a different new name, a swap, or a changed amount.
  expect(compareSnapshots(before, labelled(["Groceries", "Fuel", "Toy blocks"]), { Gas: "Gasoline" }).labelChanges).toHaveLength(1);
  expect(compareSnapshots(before, labelled(["Gas", "Groceries", "Toy blocks"]), { Gas: "Gasoline" }).labelChanges).toHaveLength(2);
  expect(compareSnapshots(before, labelled(["Groceries", "Gasoline", "Toy blocks"], 101), { Gas: "Gasoline" }).changed).toEqual(["budget-2026/line-2/m03"]);
});
it("does not check names against a snapshot from the older tool, which has no table", () => {
  expect(compareSnapshots(labelled(["Gas"]), a).labelChanges).toEqual([]);
});
it("fails at the command line on an unmapped rename and passes with --map", () => {
  const dir = mkdtempSync(join(tmpdir(), "compare-"));
  try {
    const [x, y, map] = ["x", "y", "map"].map(name => join(dir, name));
    writeFileSync(x, JSON.stringify(labelled(["Gas"])));
    writeFileSync(y, JSON.stringify(labelled(["Gasoline"])));
    writeFileSync(map, JSON.stringify({ Gas: "Gasoline" }));
    const run = (args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/figures-compare.ts", ...args]).status;
    expect(run([x, y])).toBe(1);
    expect(run([x, y, "--map", map])).toBe(0);
    expect(run([x, y, "--map", map, "--map", map])).toBe(2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
