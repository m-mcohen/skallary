// tests/domain/recurring-candidates.test.ts -- "Add a recurring charge", From my spending: which payees are
// offered, with what, in what order, and that choosing one (saved as Mark as recurring saves it) makes a
// recurring charge on the right tab, a payee paid only once included. Names are invented.
import { expect, test } from "vitest";
import { renameMap } from "../../src/domain/merchants";
import { detectRecurring } from "../../src/domain/recurring";
import { matchesSearch, spendingCandidates, yearBefore } from "../../src/domain/recurring-candidates";
import { recurringMonth } from "../../src/domain/recurring-month";
import { seriesForTab } from "../../src/domain/recurring-tabs";
import type { NormalizedTxn } from "../../src/domain/types";

const txn = (id: string, date: string, cents: number, payee: string, accountId = "checking", extra: Partial<NormalizedTxn> = {}): NormalizedTxn =>
  ({ sourceTransactionId: id, accountId, date, amountCents: -cents, payee, merchant: null, sourceCategory: "Shopping", isTransfer: false, sourceUpdatedAt: null, ...extra }) as NormalizedTxn;

const TODAY = "2026-12-11";
const NO_RENAMES = renameMap([]);
const streaming = ["2026-09-15", "2026-10-15", "2026-11-15"].map((d, i) => txn(`s${i}`, d, 1599, "Example Streaming"));
const club = txn("c1", "2026-03-04", 12000, "Example Club", "rewards");
const parking = [txn("p1", "2026-06-15", 3000, "Pine Street Parking"), txn("p2", "2026-11-15", 2800, "Pine Street Parking")];
const parkingOnCard = txn("p3", "2026-12-01", 3000, "Pine Street Parking", "rewards");
const old = txn("o1", "2025-11-01", 9900, "Old Magazine");
const all = [...streaming, club, ...parking, parkingOnCard, old];

const candidates = (txns = all, choices = [] as Parameters<typeof detectRecurring>[3]) =>
  spendingCandidates(txns, {}, detectRecurring(txns, {}, TODAY, choices), TODAY, NO_RENAMES);

test("a payee already part of a recurring charge is not offered", () => {
  expect(candidates().map((c) => c.label)).not.toContain("Example Streaming");
});

test("one row per payee and account, newest paid first, with the newest amount and the count in the last 12 months", () => {
  expect(candidates().map((c) => [c.label, c.accountId, c.amountCents, c.lastPaid, c.timesInYear])).toEqual([
    ["Pine Street Parking", "rewards", 3000, "2026-12-01", 1],
    ["Pine Street Parking", "checking", 2800, "2026-11-15", 2],
    ["Example Club", "rewards", 12000, "2026-03-04", 1],
  ]);
});

test("a payee last paid more than 12 months ago is not offered", () => {
  expect(yearBefore(TODAY)).toBe("2025-12-11");
  expect(yearBefore("2028-02-29")).toBe("2027-02-28");
  expect(candidates().map((c) => c.label)).not.toContain("Old Magazine");
});

test("money in, a transfer, or a row with no name is never offered", () => {
  const refund = { ...txn("r1", "2026-12-02", 500, "Refund Shop"), amountCents: 500 };
  const transfer = txn("t1", "2026-12-02", 50000, "Card Payment", "checking", { isTransfer: true });
  const nameless = txn("n1", "2026-12-02", 700, "", "checking", { payee: null });
  expect(candidates([refund, transfer, nameless])).toEqual([]);
});

test("the guess is the rhythm the payee's payments keep; none for one payment", () => {
  const monthlyTwice = [txn("m1", "2026-10-05", 4500, "Northgate Fitness"), txn("m2", "2026-11-05", 4500, "Northgate Fitness")];
  expect(candidates(monthlyTwice)[0].guess).toBe("monthly");
  expect(candidates([club])[0].guess).toBeNull();
});

test("the search matches the name or the shown name, in any capitals", () => {
  expect(matchesSearch({ label: "NGF CLUB 0042", shownName: "Northgate Fitness" }, "northgate")).toBe(true);
  expect(matchesSearch({ label: "Pine Street Parking", shownName: "Pine Street Parking" }, "PINE")).toBe(true);
  expect(matchesSearch({ label: "Pine Street Parking", shownName: "Pine Street Parking" }, "club")).toBe(false);
  expect(matchesSearch({ label: "Pine Street Parking", shownName: "Pine Street Parking" }, "  ")).toBe(true);
});

test("a payee paid once, chosen as Every year, becomes a yearly recurring charge and leaves the list", () => {
  const [row] = candidates([club]);
  const choice = { payeeKey: row.payeeKey, accountId: row.accountId, choice: "recurring" as const, cadence: "annual" as const, label: row.label, createdAt: "2026-12-11T12:00:00.000Z" };
  const series = detectRecurring([club], {}, TODAY, [choice]);
  expect(seriesForTab(series, "yearly").map((s) => [s.label, s.nextExpected])).toEqual([["Example Club", "2027-03-04"]]);
  expect(seriesForTab(series, "monthly")).toEqual([]);
  expect(candidates([club], [choice])).toEqual([]);
});

test("a payee paid once, chosen as Every month, shows on Monthly and is due this month when its date is this month", () => {
  const recent = txn("n1", "2026-11-28", 4500, "Northgate Fitness");
  const [row] = candidates([recent]);
  const choice = { payeeKey: row.payeeKey, accountId: row.accountId, choice: "recurring" as const, cadence: "monthly" as const, label: row.label, createdAt: "2026-12-11T12:00:00.000Z" };
  const monthly = seriesForTab(detectRecurring([recent], {}, TODAY, [choice]), "monthly");
  expect(monthly.map((s) => s.label)).toEqual(["Northgate Fitness"]);
  expect(recurringMonth(monthly, "2026-12", TODAY)).toMatchObject({ remainingCents: 4500, items: [{ date: "2026-12-28", status: "upcoming" }] });
});
