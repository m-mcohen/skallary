// tests/scripts/readme.test.ts -- the README tells a Mac or Linux person how to install and start,
// where their data lives, what they can change to suit their household, and where the guides for
// developers are. It keeps every Windows step.
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const readme = () => readFileSync(resolve("README.md"), "utf8");

test("the README explains installing and starting on a Mac or Linux, beside the Windows steps", () => {
  for (const part of [
    "tested automatically on every change, and not yet by a person",
    "~/Library/Application Support/skallary", "~/.local/share/skallary",
    "./start.sh", "./start-sample.sh", "./bin/skl help",
    "Start.cmd", "Start-Sample.cmd", "%LOCALAPPDATA%\\skallary",
  ]) expect(readme(), part).toContain(part);
  expect(readme()).not.toContain("It runs on Windows only");
});

test("the README says what a household can change and where the developer guides are", () => {
  for (const part of [
    "Settings, Pages and layout", "**Customize**", "What do you want to use?", "starter pack", "**Start from**",
    "(docs/api.md)", "(docs/packs.md)", "(docs/bank-feeds.md)",
  ]) expect(readme(), part).toContain(part);
});
