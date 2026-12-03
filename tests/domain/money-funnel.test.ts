import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// Every dollar amount becomes text in src/domain/money.ts and nowhere else, so the symbol
// and the number style are named once. This fails when a screen formats cents by hand.
const ROOT = join(__dirname, "../..");
const FOLDERS = ["src", "server", "cli"];
const FUNNEL = "src/domain/money.ts";

const PATTERNS = [
  /\/\s*100\s*\)*\s*\.to(Fixed|LocaleString)\(/, // cents / 100 turned into text, behind any number of closing brackets
  /String\(.*\/\s*100\s*\)/, // String(... / 100), nested calls included
  /formatCents\(.*\)\.replace\(/, // the symbol stripped by hand
  /\$\$\{/, // a literal $ in front of an interpolation
  /toLocaleString\("en-US"/, // a number formatted for the US outside money.ts
];
const ALLOWED = ["src/domain/holidays.ts"]; // a count of holidays, not money

const looksLikeMoneyText = (line: string) => PATTERNS.some((p) => p.test(line));

function offenders(): string[] {
  const found: string[] = [];
  for (const folder of FOLDERS) {
    const dir = join(ROOT, folder);
    const files = readdirSync(dir, { recursive: true })
      .map((f) => String(f).replace(/\\/g, "/"))
      .filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))
      .sort();
    for (const file of files) {
      const path = `${folder}/${file}`;
      if (path === FUNNEL || ALLOWED.includes(path)) continue;
      readFileSync(join(dir, file), "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          if (looksLikeMoneyText(line)) found.push(`${path}:${i + 1}`);
        });
    }
  }
  return found;
}

test("dollar amounts become text only in src/domain/money.ts", () => {
  expect(offenders()).toEqual([]);
});

test("the guard sees a division nested inside another call", () => {
  for (const line of [
    "String(Math.abs(x.cents) / 100)",
    "((a.b ?? 0) / 100).toFixed(2)",
    'formatCents(f(x)).replace("$", "")',
    'Math.round(c / 100).toLocaleString("en-US")',
  ]) {
    expect(looksLikeMoneyText(line), line).toBe(true);
  }
});
