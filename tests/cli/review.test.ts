// skl review and skl review file against a real server on the invented household of
// tests/server/review-fixture.ts: the printed list, filing by number, --rule, --dry-run, --json,
// and refusals passed on in the app's own words with exit 1.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { execFile } from "node:child_process";
import { startReviewServer } from "../server/review-fixture";
import { runAppVerb, SAMPLE_BANNER } from "../../cli/app-verbs.js";
import { REVIEW_CHANGED, REVIEW_NO_RULE } from "../../src/domain/review";

let fx: Awaited<ReturnType<typeof startReviewServer>>;
beforeAll(async () => { fx = await startReviewServer("skl-review-cli-"); });
afterAll(() => fx.close());

/** One command in this process, against the fixture server. */
const app = async (...args: string[]) => {
  const lines: string[] = [];
  await runAppVerb(args, { base: fx.origin, dryRun: args.includes("--dry-run"), out: (l) => lines.push(l) });
  return lines;
};
/** The real CLI in a child process, for the exit code and the error stream. */
const run = (...args: string[]) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
    execFile(process.execPath, ["--import", "tsx", "cli/finance.ts", ...args], { encoding: "utf8", env: { ...process.env, SKALLARY_SAMPLE: "" } }, (err, stdout, stderr) => {
      done({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
const port = () => new URL(fx.origin).port;
const batchOf = (lines: string[]) => lines[0].match(/Batch: ([0-9a-f]+)$/)![1];
const adjustments = () => fx.repo.getTransactionAdjustments().map((a) => a.sourceTransactionId).sort();

describe("skl review", () => {
  test("prints each row's number, date, merchant, amount, account and likely category, then how to file", async () => {
    const lines = await app("review");
    expect(lines[0]).toMatch(/^4 transactions have no category, newest first\. Batch: [0-9a-f]{10}$/);
    expect(lines[2]).toMatch(/^#\s+Date\s+Merchant\s+Amount\s+Account\s+Likely category$/);
    expect(lines[3]).toMatch(/^1\s+2026-03-21\s+Lantern Books\s+-\$51\.29\s+Everyday Card$/);
    expect(lines[4]).toMatch(/^2\s+2026-03-14\s+Noodle Bar Uptown\s+-\$33\.91\s+Everyday Checking\s+Dining$/);
    expect(lines).toContain(`To file: skl review file <numbers> "<category>" --batch ${batchOf(lines)}`);
  });
  test("--json prints the route's answer as one JSON value", async () => {
    const lines = await app("review", "--json");
    const list = JSON.parse(lines.join("\n"));
    expect(Object.keys(list)).toEqual(["batch", "rows"]);
    expect(list.rows.map((r: { sourceTransactionId: string }) => r.sourceTransactionId)).toEqual(["u4", "u3", "u2", "u1"]);
  });
  test("--dry-run files nothing and says what would be filed, after the app has checked it", async () => {
    const batch = batchOf(await app("review"));
    const lines = await app("review", "file", "2,3", "Dining", "--batch", batch, "--dry-run");
    expect(lines).toEqual([
      "This was a dry run, so nothing was changed.",
      "Without --dry-run, the result would be: 2 transactions filed as Dining.",
      "2. 2026-03-14 Noodle Bar Uptown, -$33.91, Everyday Checking",
      "3. 2026-03-09 Noodle Bar Uptown, -$22.43, Everyday Card",
    ]);
    expect(adjustments()).toEqual([]);
    // The app still refuses a dry run of a list it does not keep.
    await expect(app("review", "file", "1", "Dining", "--batch", "0000000000", "--dry-run")).rejects.toThrow("That review list is not kept any more");
  });
  test("files by number and says how to undo; filing the same numbers again is refused", async () => {
    const batch = batchOf(await app("review"));
    const lines = await app("review", "file", "1", "Books", "--batch", batch);
    expect(lines).toEqual([
      "Filed 1 transaction as Books:",
      "1. 2026-03-21 Lantern Books, -$51.29, Everyday Card",
      "Undo: each filing is listed under Recent categorizations on the Transactions screen.",
    ]);
    expect(adjustments()).toEqual(["u4"]);
    await expect(app("review", "file", "1", "Books", "--batch", batch)).rejects.toThrow(REVIEW_CHANGED);
  });
  test("a filing with --json is one JSON value with each filing's id for Undo", async () => {
    const batch = batchOf(await app("review"));
    const r = JSON.parse((await app("review", "file", "3", "Groceries", "--batch", batch, "--json")).join("\n"));
    expect(r.rows).toHaveLength(1);
    expect(typeof r.rows[0].filingId).toBe("number");
  });
});

describe("refusals", () => {
  test("words are checked before anything is sent", async () => {
    await expect(app("review", "file", "1,1", "Books", "--batch", "x")).rejects.toThrow("Row 1 is named twice. Name each row once.");
    await expect(app("review", "file", "one", "Books", "--batch", "x")).rejects.toThrow(/^Give the row numbers/);
    await expect(app("review", "file", "1", "Books")).rejects.toThrow("Add --batch with the batch word skl review printed.");
    await expect(app("review", "file", "1")).rejects.toThrow("Give the row numbers and the category");
    await expect(app("review", "--everything")).rejects.toThrow("skl review has no option --everything. Its options: --batch.");
    await expect(app("review", "list")).rejects.toThrow("Use skl review to list");
    await expect(app("review", "--db", "invented.db")).rejects.toThrow("skl review reads the open app, not a database file.");
  });
  test("--rule is refused with nothing sent or written", async () => {
    const batch = batchOf(await app("review"));
    const before = adjustments();
    await expect(app("review", "file", "2", "Dining", "--batch", batch, "--rule")).rejects.toThrow(REVIEW_NO_RULE);
    await expect(app("review", "--rule")).rejects.toThrow(REVIEW_NO_RULE);
    expect(adjustments()).toEqual(before);
    expect(fx.repo.getCategorizationRules()).toEqual([]);
    const { code, stderr } = await run("review", "file", "2", "Dining", "--batch", batch, "--rule", "--port", port());
    expect([code, stderr.trim()]).toEqual([1, REVIEW_NO_RULE]);
    expect(adjustments()).toEqual(before);
  });
  test("the app's refusal is passed on in its own words with exit 1", async () => {
    const { code, stdout, stderr } = await run("review", "file", "1", "Invented Nothing", "--batch", "0000000000", "--port", port());
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr.trim()).toBe("That review list is not kept any more: lists last 30 minutes and end when the app restarts. Run skl review again; nothing was filed.");
  });
  test("outside the sample window, --db is refused with exit 1", async () => {
    const { code, stderr } = await run("review", "--db", "invented.db");
    expect(code).toBe(1);
    expect(stderr.trim()).toBe("skl review reads the open app, not a database file. Start the app and run it without --db.");
  });
});

test("reading the sample, the list starts with the sample line", async () => {
  // The fixture is not the sample, so ask a stand-in that says it is.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
    String(input).endsWith("/api/instance") ? new Response(JSON.stringify({ sample: true })) : realFetch(input, init)) as typeof fetch;
  try {
    const lines = await app("review");
    expect(lines[0]).toBe(SAMPLE_BANNER);
    expect(lines[1]).toMatch(/no category, newest first/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

// The walk-through: in the sample commands window, the --rule refusal lacked the sample line every other answer
// starts with. A refusal there starts with it too, once, and --json keeps its one JSON value.
test("in the sample, a refusal starts with the sample line", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
    String(input).endsWith("/api/instance") ? new Response(JSON.stringify({ sample: true })) : realFetch(input, init)) as typeof fetch;
  const inSample = async (...args: string[]) => {
    const lines: string[] = [];
    const error = await runAppVerb(args, { base: fx.origin, dryRun: false, sample: true, out: (l) => lines.push(l) }).then(() => "", (e: Error) => e.message);
    return { lines, error };
  };
  try {
    expect(await inSample("review", "--rule")).toEqual({ lines: [SAMPLE_BANNER], error: REVIEW_NO_RULE });
    const stale = await inSample("review", "file", "1", "Dining", "--batch", "0000000000");
    expect(stale.lines).toEqual([SAMPLE_BANNER]);
    expect(stale.error).toMatch(/That review list is not kept any more/);
    expect((await inSample("review", "--rule", "--json")).lines).toEqual([]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
