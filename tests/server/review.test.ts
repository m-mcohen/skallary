// skl review on the server: GET /api/review keeps each numbered list as a snapshot, and
// POST /api/review/file files rows of one snapshot, all or nothing. The case that matters most:
// a bank sync that inserts, changes or removes rows after the list was printed never lets a
// shown number select a different transaction, and a stale selection refuses before any write.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openReviewFixture, txn, UNFILED } from "./review-fixture";
import { REVIEW_CHANGED, REVIEW_UNKNOWN } from "../../src/domain/review";
import { ruleKeyFor } from "../../src/domain/rules";

type Repo = Awaited<ReturnType<typeof openReviewFixture>>;
let repo: Repo;
let review: typeof import("../../server/services/reviewService.js");
let categorizations: typeof import("../../server/services/categorizationService.js");
let connector: typeof import("../../server/services/connectorService.js");
let server: Server;
let origin: string;

beforeAll(async () => {
  repo = await openReviewFixture("skl-review-server-");
  review = await import("../../server/services/reviewService.js");
  categorizations = await import("../../server/services/categorizationService.js");
  connector = await import("../../server/services/connectorService.js");
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>((resolve) => { server = buildApp().listen(0, "127.0.0.1", () => resolve()); });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** Puts the fixture back: the four unfiled rows, no rules, changes, log entries or extra rows. */
beforeEach(() => {
  const db = repo.connection();
  db.prepare("DELETE FROM categorization_rules").run();
  db.prepare("DELETE FROM transaction_adjustments").run();
  db.prepare("DELETE FROM categorization_log").run();
  db.prepare("DELETE FROM transactions WHERE source_transaction_id NOT IN ('h1','h2','h3','h4','u1','u2','u3','u4')").run();
  repo.upsertTransactions(UNFILED);
  repo.upsertAccounts([{ id: "card", name: "Everyday Card", type: "credit", institution: "Test Bank", currency: "USD", isOwned: true, includeInSpend: true }]);
  review.forgetReviewLists();
});

/** Everything a filing can write, to show a refusal wrote nothing. */
const written = () => ({ rules: repo.getCategorizationRules().length, adjustments: repo.getTransactionAdjustments().length, log: repo.listCategorizationLog("").length });
const unfiledIds = () => connector.getUncategorized().map((t) => t.sourceTransactionId).sort();
const refusal = (fn: () => unknown) => {
  try { fn(); } catch (e) { return { message: (e as Error).message, status: (e as { status?: number }).status }; }
  throw new Error("expected a refusal");
};

describe("the list", () => {
  test("numbers the rows with no category, newest first, with a likely category only where history is clear", () => {
    const list = review.listReview();
    expect(list.batch).toMatch(/^[0-9a-f]{10}$/);
    expect(list.rows).toEqual([
      { number: 1, sourceTransactionId: "u4", date: "2026-03-21", merchant: "Lantern Books", amountCents: -5129, account: "Everyday Card", likelyCategory: null },
      { number: 2, sourceTransactionId: "u3", date: "2026-03-14", merchant: "Noodle Bar Uptown", amountCents: -3391, account: "Everyday Checking", likelyCategory: "Dining" },
      { number: 3, sourceTransactionId: "u2", date: "2026-03-09", merchant: "Noodle Bar Uptown", amountCents: -2243, account: "Everyday Card", likelyCategory: "Dining" },
      // Mixed Mart was filed under Groceries once and Shopping once: no suggestion.
      { number: 4, sourceTransactionId: "u1", date: "2026-03-02", merchant: "Mixed Mart", amountCents: -1817, account: "Everyday Card", likelyCategory: null },
    ]);
  });
  test("a suggestion files nothing", () => {
    const before = written();
    review.listReview();
    expect(written()).toEqual(before);
    expect(unfiledIds()).toEqual(["u1", "u2", "u3", "u4"]);
  });
});

describe("a bank sync between skl review and filing", () => {
  test("a newer row inserted after the list: number 1 still files the row that was shown as 1", () => {
    const { batch, rows } = review.listReview();
    expect(rows.slice(0, 2).map((r) => r.sourceTransactionId)).toEqual(["u4", "u3"]);
    repo.upsertTransactions([txn("u5", "card", "2026-03-28", -6017, null, "Fresh Market")]);
    // A fresh list would now call the new row 1.
    expect(review.listReview().rows[0].sourceTransactionId).toBe("u5");
    const filed = review.fileReview({ batch, numbers: [1], category: "Books" });
    expect(filed.rows.map((r) => r.sourceTransactionId)).toEqual(["u4"]);
    expect(repo.getTransactionAdjustments().map((a) => a.sourceTransactionId)).toEqual(["u4"]);
    expect(unfiledIds()).toEqual(["u1", "u2", "u3", "u5"]);
  });
  test("a changed row refuses the whole selection before any write", () => {
    const { batch } = review.listReview();
    repo.upsertTransactions([{ ...UNFILED[2], amountCents: -3392 }]); // u3, shown as number 2
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [1, 2], category: "Dining" }))).toEqual({ message: REVIEW_CHANGED, status: 409 });
    expect(written()).toEqual(before);
  });
  test.each([
    ["the bank memo", { memo: "POS 0042 LANTERN BOOKS" }],
    ["the pending flag (the charge settled)", { pending: true }],
    ["the bank's update time", { sourceUpdatedAt: "2026-03-22T10:00:00Z" }],
  ])("a change to %s refuses before any write", (_label, change) => {
    const { batch } = review.listReview();
    repo.upsertTransactions([{ ...UNFILED[3], ...change }]); // u4, shown as number 1
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [1], category: "Books" }))).toEqual({ message: REVIEW_CHANGED, status: 409 });
    expect(written()).toEqual(before);
  });
  test("a renamed account refuses, so a row is never filed under an account label that was not shown", () => {
    const { batch, rows } = review.listReview();
    expect(rows[0].account).toBe("Everyday Card");
    repo.upsertAccounts([{ id: "card", name: "Travel Card", type: "credit", institution: "Test Bank", currency: "USD", isOwned: true, includeInSpend: true }]);
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [1], category: "Books" }))).toEqual({ message: REVIEW_CHANGED, status: 409 });
    expect(written()).toEqual(before);
  });
  test("a removed row refuses the whole selection before any write", () => {
    const { batch } = review.listReview();
    repo.connection().prepare("DELETE FROM transactions WHERE source_transaction_id = 'u3'").run();
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [1, 2], category: "Dining" }))).toEqual({ message: REVIEW_CHANGED, status: 409 });
    expect(written()).toEqual(before);
  });
  test("a row that got a category since (a sync, or another filing) refuses", () => {
    const { batch } = review.listReview();
    review.fileReview({ batch, numbers: [2], category: "Dining" });
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [2, 4], category: "Dining" }))).toEqual({ message: REVIEW_CHANGED, status: 409 });
    expect(written()).toEqual(before);
  });
});

describe("kept lists", () => {
  test("an unknown batch, and every list after a restart, are refused; nothing is rebuilt from the queue", () => {
    expect(refusal(() => review.fileReview({ batch: "0000000000", numbers: [1], category: "Books" }))).toEqual({ message: REVIEW_UNKNOWN, status: 409 });
    const { batch } = review.listReview();
    review.forgetReviewLists();
    expect(refusal(() => review.fileReview({ batch, numbers: [1], category: "Books" }))).toEqual({ message: REVIEW_UNKNOWN, status: 409 });
    expect(written().adjustments).toBe(0);
  });
  test("a list expires after 30 minutes", () => {
    let clock = 1_000_000;
    const now = () => clock;
    const { batch } = review.listReview(now);
    clock += review.REVIEW_LIST_MS - 1;
    expect(review.fileReview({ batch, numbers: [1], category: "Books", dryRun: true }, { now }).rows).toHaveLength(1);
    clock += 1;
    expect(refusal(() => review.fileReview({ batch, numbers: [1], category: "Books" }, { now }))).toEqual({ message: REVIEW_UNKNOWN, status: 409 });
  });
  test("at most 100 lists are kept; the oldest is let go", () => {
    const first = review.listReview().batch;
    const second = review.listReview().batch;
    for (let i = 0; i < review.MAX_REVIEW_LISTS - 1; i++) review.listReview();
    expect(refusal(() => review.fileReview({ batch: first, numbers: [1], category: "Books", dryRun: true }))).toEqual({ message: REVIEW_UNKNOWN, status: 409 });
    expect(review.fileReview({ batch: second, numbers: [1], category: "Books", dryRun: true }).rows).toHaveLength(1);
  });
});

describe("filing", () => {
  test("several rows in one go, each with its own one-row change and its own Undo", () => {
    const { batch } = review.listReview();
    const filed = review.fileReview({ batch, numbers: [3, 2], category: "dining" });
    expect(filed.category).toBe("Dining");
    expect(filed.rows.map((r) => [r.number, r.sourceTransactionId])).toEqual([[3, "u2"], [2, "u3"]]);
    expect(filed.rules).toEqual([]);
    expect(repo.getCategorizationRules()).toEqual([]);
    expect(unfiledIds()).toEqual(["u1", "u4"]);
    const log = categorizations.listRecentCategorizations();
    expect(log.map((e) => [e.sourceTransactionId, e.fromCategory, e.toCategory]).sort()).toEqual([["u2", "Uncategorized", "Dining"], ["u3", "Uncategorized", "Dining"]]);
    for (const row of filed.rows) categorizations.undoCategorization(row.filingId!);
    expect(unfiledIds()).toEqual(["u1", "u2", "u3", "u4"]);
    expect(repo.getTransactionAdjustments()).toEqual([]);
  });
  test("--rule adds one rule for the merchant, keyed as skl file --all keys it, in one filing", () => {
    repo.upsertTransactions([txn("u6", "card", "2026-03-25", -777, null, "  Lantern BOOKS ")]);
    const { batch, rows } = review.listReview();
    const numbers = rows.filter((r) => r.merchant.toLowerCase().includes("lantern")).map((r) => r.number);
    const filed = review.fileReview({ batch, numbers, category: "Books", makeRule: true });
    expect(filed.rules).toEqual(["lantern books"]);
    expect(filed.rules).toContain(ruleKeyFor(txn("x", "card", "2026-03-25", -1, null, "  Lantern BOOKS ")));
    expect(repo.getCategorizationRules().map((r) => [r.payeeContains, r.action, r.toCategory])).toEqual([["lantern books", "categorize", "Books"]]);
    // One filing for the whole command, holding its rule; no one-row changes.
    expect(new Set(filed.rows.map((r) => r.filingId)).size).toBe(1);
    expect(repo.getTransactionAdjustments()).toHaveLength(0);
    expect(unfiledIds()).toEqual(["u1", "u2", "u3"]);
    // Later charges from the merchant now file on their own.
    repo.upsertTransactions([txn("u7", "chk", "2026-03-29", -1234, null, "Lantern Books")]);
    expect(unfiledIds()).not.toContain("u7");
  });
  test("--rule takes one merchant at a time, so one rule can never also cover another merchant's rows", () => {
    repo.upsertTransactions([txn("u10", "card", "2026-03-26", -610, null, "Example Shop"), txn("u11", "chk", "2026-03-27", -620, null, "Example Shop Annex")]);
    const { batch, rows } = review.listReview();
    const shop = rows.find((r) => r.sourceTransactionId === "u10")!.number;
    const annex = rows.find((r) => r.sourceTransactionId === "u11")!.number;
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [annex, shop], category: "Shopping", makeRule: true }))).toEqual({
      message: "--rule files one merchant at a time, and these rows come from 2: Example Shop Annex, Example Shop. Run skl review file once for each merchant. Nothing was filed.", status: 400,
    });
    expect(written()).toEqual(before);
    // Example Shop's rule also matches Example Shop Annex: it is said, and Undo returns both.
    const filed = review.fileReview({ batch, numbers: [shop], category: "Shopping", makeRule: true });
    expect(filed.alsoFiled).toEqual({ count: 1, accounts: ["Everyday Checking"], firstDate: "2026-03-27", lastDate: "2026-03-27" });
    expect(unfiledIds()).not.toContain("u11");
    expect(categorizations.undoCategorization(filed.rows[0].filingId!)).toEqual({ undone: true });
    expect(unfiledIds()).toContain("u10");
    expect(unfiledIds()).toContain("u11");
  });
  test("--rule says how many other rows its rule filed, on which accounts and dates", () => {
    const { batch } = review.listReview();
    const dry = review.fileReview({ batch, numbers: [2], category: "Dining", makeRule: true, dryRun: true });
    expect(dry.alsoFiled).toEqual({ count: 1, accounts: ["Everyday Card"], firstDate: "2026-03-09", lastDate: "2026-03-09" });
    const filed = review.fileReview({ batch, numbers: [2], category: "Dining", makeRule: true });
    expect(filed.alsoFiled).toEqual(dry.alsoFiled);
    expect(review.fileReview({ batch, numbers: [4], category: "Shopping" }).alsoFiled).toEqual({ count: 0, accounts: [], firstDate: null, lastDate: null });
  });
  test("--rule refuses Transfer, which would also turn the merchant's past purchases into transfers", () => {
    const { batch } = review.listReview();
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [2], category: "Transfer", makeRule: true }))).toEqual({
      message: 'A rule from skl review cannot file a merchant as Transfer, because it would also turn that merchant\'s past purchases, already filed, into transfers. File these rows as Transfer without --rule. To make a transfer rule on purpose, use skl file "<merchant>" "Transfer" --all. Nothing was filed.', status: 400,
    });
    expect(written()).toEqual(before);
  });
  test("a row an earlier correction would send elsewhere refuses, naming where it would land", () => {
    repo.addTransactionAdjustment({ matchKind: "category_amount", matchCategory: "Dining", action: "recategorize", toCategory: "Groceries", note: "invented" });
    repo.addTransactionAdjustment({ matchKind: "category_amount", matchCategory: "Books", action: "exclude", note: "invented" });
    const { batch } = review.listReview();
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [2], category: "Dining", makeRule: true }))).toEqual({
      message: "Row 2 would end up under Groceries, not Dining; an earlier correction on Transactions decides it. Nothing was filed.", status: 400,
    });
    expect(refusal(() => review.fileReview({ batch, numbers: [1], category: "Books", makeRule: true }))).toEqual({
      message: "Row 1 would end up left out of the app, not Books; an earlier correction on Transactions decides it. Nothing was filed.", status: 400,
    });
    expect(written()).toEqual(before);
  });
  test("Undo of a --rule filing really returns its rows to no category", () => {
    const { batch } = review.listReview();
    const filed = review.fileReview({ batch, numbers: [2, 3], category: "Dining", makeRule: true });
    expect(unfiledIds()).toEqual(["u1", "u4"]);
    // Undo whichever row's filing is named: each row is honest about what it undoes.
    expect(categorizations.undoCategorization(filed.rows[1].filingId!)).toEqual({ undone: true });
    expect(unfiledIds()).toEqual(["u1", "u2", "u3", "u4"]);
    expect(repo.getCategorizationRules()).toEqual([]);
    expect(categorizations.undoCategorization(filed.rows[0].filingId!)).toEqual({ undone: false });
  });
  test("--rule on a row its merchant rule would not file refuses the whole filing", () => {
    // The payee is blank, so the rule (keyed on the merchant field) cannot match the payee.
    repo.upsertTransactions([{ ...txn("u9", "card", "2026-03-31", -505, null, null), merchant: "Quiet Shop" }]);
    const { batch, rows } = review.listReview();
    const row = rows.find((r) => r.sourceTransactionId === "u9")!.number;
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [row], category: "Books", makeRule: true }))).toEqual({
      message: `Row ${row} would end up with no category, not Books; a rule on its merchant name would not match it, so file it without --rule. Nothing was filed.`, status: 400,
    });
    expect(written()).toEqual(before);
  });
  test("--rule on a row with no merchant name refuses the whole filing", () => {
    repo.upsertTransactions([txn("u8", "card", "2026-03-30", -404, null, null)]);
    const { batch, rows } = review.listReview();
    const nameless = rows.find((r) => r.sourceTransactionId === "u8")!.number;
    const before = written();
    expect(refusal(() => review.fileReview({ batch, numbers: [2, nameless], category: "Books", makeRule: true }))).toEqual({
      message: `Row ${nameless} has no merchant name, so it cannot become a rule. File it without --rule. Nothing was filed.`, status: 400,
    });
    expect(written()).toEqual(before);
    // Without --rule it files as one row.
    expect(review.fileReview({ batch, numbers: [nameless], category: "Books" }).rows[0].sourceTransactionId).toBe("u8");
  });
  test("a failure part way through rolls every row back", () => {
    const { batch } = review.listReview();
    let calls = 0;
    const fileOne = (f: Parameters<typeof categorizations.fileCategorization>[0]) => {
      if (++calls === 2) throw new Error("invented failure");
      return categorizations.fileCategorization(f);
    };
    expect(() => review.fileReview({ batch, numbers: [1, 2, 3], category: "Dining" }, { fileOne })).toThrow("invented failure");
    expect(written()).toEqual({ rules: 0, adjustments: 0, log: 0 });
    expect(unfiledIds()).toEqual(["u1", "u2", "u3", "u4"]);
  });
  test("a dry run checks everything and writes nothing", () => {
    const { batch } = review.listReview();
    const filed = review.fileReview({ batch, numbers: [2, 3], category: "Dining", makeRule: true, dryRun: true });
    expect(filed).toMatchObject({ dryRun: true, category: "Dining", rules: ["noodle bar uptown"] });
    expect(filed.rows.map((r) => [r.number, r.filingId])).toEqual([[2, null], [3, null]]);
    expect(written()).toEqual({ rules: 0, adjustments: 0, log: 0 });
    // A dry run is still refused for a stale list.
    repo.upsertTransactions([{ ...UNFILED[1], date: "2026-03-10" }]);
    expect(refusal(() => review.fileReview({ batch, numbers: [3], category: "Dining", dryRun: true }))).toEqual({ message: REVIEW_CHANGED, status: 409 });
  });
  test("bad numbers and unknown categories are refused before any write", () => {
    const { batch } = review.listReview();
    expect(refusal(() => review.fileReview({ batch, numbers: [5], category: "Dining" }))).toEqual({ message: "That review list has no row 5; it has rows 1 to 4. Nothing was filed.", status: 400 });
    expect(refusal(() => review.fileReview({ batch, numbers: [1, 1], category: "Dining" }))).toEqual({ message: "Row 1 is named twice. Name each row once.", status: 400 });
    expect(refusal(() => review.fileReview({ batch, numbers: [0], category: "Dining" })).status).toBe(400);
    expect(refusal(() => review.fileReview({ batch, numbers: [1], category: "Invented Nothing" }))).toEqual({
      message: 'There is no category named "Invented Nothing". Use a name the category picker on Transactions shows, or Transfer. Nothing was filed.', status: 400,
    });
    expect(written()).toEqual({ rules: 0, adjustments: 0, log: 0 });
  });
  test("Transfer files the row as a transfer", () => {
    const { batch } = review.listReview();
    const filed = review.fileReview({ batch, numbers: [4], category: "transfer" });
    expect(filed.category).toBe("Transfer (not spending)");
    expect(repo.getTransactionAdjustments().map((a) => [a.sourceTransactionId, a.action])).toEqual([["u1", "transfer"]]);
  });
});

describe("the routes", () => {
  const post = (body: unknown) => fetch(`${origin}/api/review/file`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  test("GET /api/review lists; POST /api/review/file answers 200, 400 and 409 with the refusal's words", async () => {
    const list = await (await fetch(`${origin}/api/review`)).json() as { batch: string; rows: unknown[] };
    expect(list.rows).toHaveLength(4);
    const bad = await post({ batch: list.batch, numbers: [9], category: "Books" });
    expect([bad.status, (await bad.json()).error]).toEqual([400, "That review list has no row 9; it has rows 1 to 4. Nothing was filed."]);
    const unknown = await post({ batch: "nope", numbers: [1], category: "Books" });
    expect([unknown.status, (await unknown.json()).error]).toEqual([409, REVIEW_UNKNOWN]);
    const ok = await post({ batch: list.batch, numbers: [1], category: "Books" });
    expect(ok.status).toBe(200);
    expect((await ok.json()).rows[0].sourceTransactionId).toBe("u4");
    const again = await post({ batch: list.batch, numbers: [1], category: "Books" });
    expect([again.status, (await again.json()).error]).toEqual([409, REVIEW_CHANGED]);
  });
});
