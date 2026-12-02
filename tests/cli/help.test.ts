import { expect, test } from "vitest";
import { spawnSync } from "node:child_process";

function help(): string {
  const result = spawnSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "help"], { encoding: "utf8", env: { ...process.env, SKALLARY_SAMPLE: "0" } });
  return result.stdout + result.stderr;
}
test("help names skl, never finance", () => {
  const text = help();
  expect(text).toContain("skl accounts");
  expect(text).not.toContain("finance");
});
test("help has the eight headings in order", () => {
  const headings = help().split(/\r?\n/).filter((line) => /^(Accounts|Budget|Recurring charges|Goals|Wish list|What-ifs|Forecast and runway|Bank)$/.test(line));
  expect(headings).toEqual(["Accounts", "Budget", "Recurring charges", "Goals", "Wish list", "What-ifs", "Forecast and runway", "Bank"]);
});
test("no help line over 100 characters", () => {
  const lines = help().trim().split(/\r?\n/);
  expect(lines.every((line) => line.length <= 100)).toBe(true);
});
