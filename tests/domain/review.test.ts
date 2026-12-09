// skl review's pure parts: the numbered rows, the likely category, the numbers a person types,
// and the check that a number still names the row that was shown.
import { describe, expect, test } from "vitest";
import {
  REVIEW_CHANGED, likelyCategory, parseReviewNumbers, reviewFingerprint, reviewRows, selectReviewRows, validateReviewRequest,
  type ReviewSnapshotRow,
} from "../../src/domain/review";
import type { Account, NormalizedTxn } from "../../src/domain/types";

const t = (id: string, date: string, amountCents: number, payee: string | null, sourceCategory: string | null = null, extra: Partial<NormalizedTxn> = {}): NormalizedTxn => ({
  sourceTransactionId: id, accountId: "card", date, amountCents, sourceCategory, merchant: payee, payee, isTransfer: false, sourceUpdatedAt: null, ...extra,
});
const accounts = [{ id: "card", name: "Everyday Card" }] as Account[];
const snapshotOf = (rows: NormalizedTxn[]): ReviewSnapshotRow[] =>
  reviewRows(rows, [], {}, accounts).map((row) => ({ row, fingerprint: reviewFingerprint(rows.find((x) => x.sourceTransactionId === row.sourceTransactionId)!, row.account) }));

describe("the numbered rows", () => {
  test("newest first, then by transaction id, numbered from 1, with every field shown", () => {
    const rows = reviewRows([t("b", "2026-03-01", -500, "Corner Cafe"), t("c", "2026-03-09", -700, "Lantern Books"), t("a", "2026-03-01", -300, null, null, { description: "POS 1234" })], [], {}, accounts);
    expect(rows).toEqual([
      { number: 1, sourceTransactionId: "c", date: "2026-03-09", merchant: "Lantern Books", amountCents: -700, account: "Everyday Card", likelyCategory: null },
      { number: 2, sourceTransactionId: "a", date: "2026-03-01", merchant: "POS 1234", amountCents: -300, account: "Everyday Card", likelyCategory: null },
      { number: 3, sourceTransactionId: "b", date: "2026-03-01", merchant: "Corner Cafe", amountCents: -500, account: "Everyday Card", likelyCategory: null },
    ]);
  });
});

describe("the likely category", () => {
  const history = [
    t("h1", "2026-01-05", -900, "Corner Cafe", "Coffee"),
    t("h2", "2026-02-05", -950, "  CORNER CAFE ", "Coffee"),
    t("h3", "2026-01-07", -4000, "Mixed Mart", "Groceries"),
    t("h4", "2026-02-07", -1500, "Mixed Mart", "Shopping"),
    t("h5", "2026-02-09", -2000, "Lantern Books", "Ignored", { isTransfer: true }),
  ];
  test("one clear category under the same normalized merchant key is suggested, through the category mapping", () => {
    expect(likelyCategory(t("u", "2026-03-01", -800, "corner cafe"), history, {})).toBe("Coffee");
    expect(likelyCategory(t("u", "2026-03-01", -800, "Corner Cafe"), history, { Coffee: "Dining" })).toBe("Dining");
  });
  test("a merchant filed under two categories gives no suggestion", () => {
    expect(likelyCategory(t("u", "2026-03-01", -800, "Mixed Mart"), history, {})).toBeNull();
  });
  test("transfers, unknown merchants and rows with no name give no suggestion", () => {
    expect(likelyCategory(t("u", "2026-03-01", -800, "Lantern Books"), history, {})).toBeNull();
    expect(likelyCategory(t("u", "2026-03-01", -800, "Nowhere Shop"), history, {})).toBeNull();
    expect(likelyCategory(t("u", "2026-03-01", -800, null), history, {})).toBeNull();
  });
});

describe("the numbers a person types", () => {
  test("one number or several, comma-separated", () => {
    expect(parseReviewNumbers("3")).toEqual([3]);
    expect(parseReviewNumbers("1, 3,4")).toEqual([1, 3, 4]);
  });
  test("anything else is refused in plain words", () => {
    for (const word of ["0", "-1", "a", "1.5", "", "1,,2", "1-3"]) expect(parseReviewNumbers(word), word).toMatch(/^Give the row numbers/);
    expect(parseReviewNumbers("2,2")).toBe("Row 2 is named twice. Name each row once.");
  });
  test("the filing request is checked field by field", () => {
    expect(validateReviewRequest({ batch: "b", numbers: [2, 1], category: " Dining " })).toEqual({ batch: "b", numbers: [2, 1], category: "Dining", makeRule: false, dryRun: false });
    expect(validateReviewRequest({ numbers: [1], category: "Dining" })).toBe("Give the batch word that skl review printed.");
    expect(validateReviewRequest({ batch: "b", numbers: [], category: "Dining" })).toMatch(/^Give the row numbers/);
    expect(validateReviewRequest({ batch: "b", numbers: ["1"], category: "Dining" })).toMatch(/^Give the row numbers/);
    expect(validateReviewRequest({ batch: "b", numbers: [1, 1], category: "Dining" })).toBe("Row 1 is named twice. Name each row once.");
    expect(validateReviewRequest({ batch: "b", numbers: [1], category: " " })).toBe("Give the category to file the rows under.");
    expect(validateReviewRequest({ batch: "b", numbers: [1], category: "Dining", makeRule: "yes" })).toBe("makeRule must be true or false.");
  });
});

describe("a number names only the row that was shown", () => {
  const shown = [t("old", "2026-03-01", -500, "Corner Cafe"), t("mid", "2026-03-05", -700, "Lantern Books")];
  const snapshot = snapshotOf(shown); // 1 = mid, 2 = old

  test("a newer row from a sync does not move the numbers", () => {
    const now = [t("new", "2026-03-20", -999, "Fresh Market"), ...shown];
    const chosen = selectReviewRows(snapshot, accounts, [1], now);
    expect(typeof chosen === "string" ? chosen : chosen.map((c) => c.txn.sourceTransactionId)).toEqual(["mid"]);
  });
  test("a changed, removed or filed row refuses the whole selection", () => {
    expect(selectReviewRows(snapshot, accounts, [2, 1], [shown[0], { ...shown[1], amountCents: -701 }])).toBe(REVIEW_CHANGED);
    expect(selectReviewRows(snapshot, accounts, [2, 1], [shown[0], { ...shown[1], date: "2026-03-06" }])).toBe(REVIEW_CHANGED);
    expect(selectReviewRows(snapshot, accounts, [2, 1], [shown[0], { ...shown[1], payee: "Lantern Books #2" }])).toBe(REVIEW_CHANGED);
    expect(selectReviewRows(snapshot, accounts, [2, 1], [shown[0]])).toBe(REVIEW_CHANGED);
  });
  test("the check covers everything that can change a row or what was shown for it", () => {
    const row = shown[1];
    const base = reviewFingerprint(row, "Everyday Card");
    for (const change of [{ memo: "POS 42" }, { pending: true }, { sourceUpdatedAt: "2026-03-06T00:00:00Z" }, { description: "LANTERN" }, { merchant: "Lantern" }, { accountId: "chk" }])
      expect(reviewFingerprint({ ...row, ...change }, "Everyday Card"), JSON.stringify(change)).not.toBe(base);
    expect(reviewFingerprint(row, "Travel Card")).not.toBe(base);
  });
  test("a number the list does not have is refused", () => {
    expect(selectReviewRows(snapshot, accounts, [3], shown)).toBe("That review list has no row 3; it has rows 1 to 2. Nothing was filed.");
  });
});
