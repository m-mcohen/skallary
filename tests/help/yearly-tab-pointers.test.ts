// tests/help/yearly-tab-pointers.test.ts -- the Recurring tab is "Yearly" (page heading "Recurring: Yearly").
// No screen text, help, guide or code comment may still send people to the old "Yearly bills" tab.
// ("Yearly bills" stays the name of the extra and of the card inside the tab.)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const ROOT = join(__dirname, "..", "..");
const OLD = [/Recurring, Yearly bills/, /Recurring > Yearly bills/, /Yearly bills(\*\*)? tab/, /tab of Recurring/, /then (the )?\*\*Yearly bills\*\*/];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|md)$/.test(name) ? [path] : [];
  });
}

test("nothing points to the old Yearly bills tab", () => {
  const found: string[] = [];
  for (const path of [...files(join(ROOT, "src")), ...files(join(ROOT, "server")), ...files(join(ROOT, "cli")), ...files(join(ROOT, "docs")), join(ROOT, "README.md")]) {
    const text = readFileSync(path, "utf8");
    for (const re of OLD) if (re.test(text)) found.push(`${path.slice(ROOT.length + 1)}: ${re}`);
  }
  expect(found).toEqual([]);
});
