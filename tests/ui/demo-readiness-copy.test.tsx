// tests/ui/demo-readiness-copy.test.tsx
//
// Task 3.5: the owner's 150 decisions on the review sheet, each with its final action and the rendered test that
// checks it. The rendered tests sit beside each component's other tests (where its fixtures are); this file is the
// ledger's check: every row is present once with a valid action, its source file exists, and the rendered test it
// points to exists by title. A row that points at a test that was renamed or deleted fails here.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import { copyCases, type CopyCase } from "./demo-readiness-copy-cases";

const ROOT = new URL("../../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, ROOT), "utf8");

function checkRows(lo: number, hi: number) {
  const rows = copyCases.filter((c) => c.id >= lo && c.id <= hi);
  test(`every id from ${lo} to ${hi} appears exactly once`, () => {
    expect(rows.map((c) => c.id).sort((a, b) => a - b)).toEqual(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i));
  });
  test(`rows ${lo} to ${hi} each name an existing source file and an existing rendered test`, () => {
    const missing: string[] = [];
    for (const c of rows as CopyCase[]) {
      if (!["Cut", "Trim", "Keep", "Move to Help"].includes(c.action)) missing.push(`#${c.id} action ${c.action}`);
      if (!existsSync(new URL(c.file, ROOT))) missing.push(`#${c.id} source ${c.file}`);
      const [file, title] = c.test.split(" :: ");
      if (!existsSync(new URL(file, ROOT)) || !read(file).includes(title)) missing.push(`#${c.id} test ${c.test}`);
      if (c.action === "Move to Help") {
        // A moved explanation is checked in two places: gone from the page, present in the Help article.
        const [hf, ht] = (c.helpTest ?? "").split(" :: ");
        if (!hf || !existsSync(new URL(hf, ROOT)) || !read(hf).includes(ht)) missing.push(`#${c.id} help test ${c.helpTest}`);
      }
    }
    expect(missing).toEqual([]);
  });
}

describe("rows 1-57", () => {
  checkRows(1, 57);
});

describe("rows 58-96", () => {
  checkRows(58, 96);
});

describe("rows 97-150", () => {
  checkRows(97, 150);
});

describe("ledger completeness", () => {
  test("every integer 1 through 150 appears exactly once", () => {
    expect(copyCases.map((c) => c.id).sort((a, b) => a - b)).toEqual(Array.from({ length: 150 }, (_, i) => i + 1));
  });

  test("the final counts after the owner's overrides: 42 Cut, 77 Trim, 25 Keep, 6 Move to Help", () => {
    const count = (a: string) => copyCases.filter((c) => c.action === a).length;
    expect([count("Cut"), count("Trim"), count("Keep"), count("Move to Help")]).toEqual([42, 77, 25, 6]);
  });

  test("the rows the owner decided to keep are exactly these", () => {
    expect(copyCases.filter((c) => c.action === "Keep").map((c) => c.id)).toEqual([11, 16, 17, 21, 23, 28, 35, 39, 41, 43, 44, 47, 48, 49, 70, 73, 74, 91, 92, 106, 132, 134, 135, 136, 142]);
  });
});
