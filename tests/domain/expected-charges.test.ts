// tests/domain/expected-charges.test.ts -- charges the household expects but has not paid yet: when one shows,
// when it counts as paid (same shown name, within 10%, same account when set), "Not seen yet" once its day has
// passed, hidden once the recurring finder has a series for it, and the month's totals. Names are invented.
import { describe, expect, test } from "vitest";
import {
  coveredBySeries, dueDateIn, expectedForMonth, firstPaymentOf, nearExpected, ordinalDay, validateExpectedCharge, withExpected,
  type ExpectedCharge,
} from "../../src/domain/expected-charges";
import { renameMap } from "../../src/domain/merchants";
import { detectRecurring } from "../../src/domain/recurring";
import { recurringMonth } from "../../src/domain/recurring-month";
import type { NormalizedTxn } from "../../src/domain/types";

const gym = (over: Partial<ExpectedCharge> = {}): ExpectedCharge => ({
  id: 1, label: "Northgate Fitness", amountCents: 4500, planningCategory: "Memberships", accountId: null,
  dayOfMonth: 5, startMonth: "2027-01", createdAt: "2026-12-11T12:00:00.000Z", archivedAt: null, ...over,
});

const txn = (id: string, date: string, cents: number, payee = "Northgate Fitness", accountId = "checking"): NormalizedTxn =>
  ({ sourceTransactionId: id, accountId, date, amountCents: -cents, payee, merchant: null, sourceCategory: "Memberships", isTransfer: false, sourceUpdatedAt: null }) as NormalizedTxn;

const NO_RENAMES = renameMap([]);
const inputs = (month: string, today: string, txns: NormalizedTxn[] = [], series = detectRecurring(txns, {}, today)) =>
  ({ month, today, txns, mapping: {}, renames: NO_RENAMES, series });

describe("when an expected charge shows", () => {
  test("not before its start month, and every month from it on", () => {
    expect(expectedForMonth([gym()], inputs("2026-12", "2026-12-11"))).toEqual([]);
    expect(expectedForMonth([gym()], inputs("2027-01", "2026-12-11"))).toMatchObject([{ status: "upcoming", date: "2027-01-05", amountCents: 4500 }]);
    expect(expectedForMonth([gym()], inputs("2027-02", "2027-01-20"))).toHaveLength(1);
  });

  test("a removed one never shows", () => {
    expect(expectedForMonth([gym({ archivedAt: "2027-01-02T00:00:00.000Z" })], inputs("2027-01", "2027-01-01"))).toEqual([]);
  });

  test("its day in a shorter month is that month's last day", () => {
    expect(dueDateIn({ dayOfMonth: 31 }, "2027-02")).toBe("2027-02-28");
    expect(dueDateIn({ dayOfMonth: 31 }, "2028-02")).toBe("2028-02-29");
    expect(firstPaymentOf({ dayOfMonth: 5, startMonth: "2027-01" })).toBe("2027-01-05");
  });
});

describe("paid, not paid, and not seen yet", () => {
  test("a payment that month with the same name counts as paid, at the paid amount", () => {
    const items = expectedForMonth([gym()], inputs("2027-01", "2027-01-20", [txn("p1", "2027-01-04", 4600)]));
    expect(items).toMatchObject([{ status: "paid", date: "2027-01-04", amountCents: 4600 }]);
  });

  test("the name is matched in any capitals, and by the name the Merchant column shows after a rename", () => {
    expect(expectedForMonth([gym()], inputs("2027-01", "2027-01-20", [txn("p1", "2027-01-04", 4500, "NORTHGATE FITNESS")]))[0].status).toBe("paid");
    const renamed = { ...inputs("2027-01", "2027-01-20", [txn("p1", "2027-01-04", 4500, "NGF CLUB 0042")]), renames: renameMap([{ sourceName: "NGF CLUB 0042", displayName: "Northgate Fitness" }]) };
    expect(expectedForMonth([gym()], renamed)[0].status).toBe("paid");
  });

  test("another name, or a payment in another month, does not count", () => {
    expect(expectedForMonth([gym()], inputs("2027-01", "2027-01-03", [txn("p1", "2027-01-04", 4500, "Harbor Water Co")]))[0].status).toBe("upcoming");
    expect(expectedForMonth([gym()], inputs("2027-02", "2027-02-03", [txn("p1", "2027-01-04", 4500)]))[0].status).toBe("upcoming");
  });

  test("a payment within 10% counts, the boundary included; a cent past it does not", () => {
    expect(nearExpected(-4950, 4500)).toBe(true);
    expect(nearExpected(-4050, 4500)).toBe(true);
    expect(nearExpected(-4951, 4500)).toBe(false);
    expect(nearExpected(-4049, 4500)).toBe(false);
    expect(expectedForMonth([gym()], inputs("2027-01", "2027-01-03", [txn("p1", "2027-01-04", 4950)]))[0].status).toBe("paid");
    expect(expectedForMonth([gym()], inputs("2027-01", "2027-01-03", [txn("p1", "2027-01-04", 4951)]))[0].status).toBe("upcoming");
  });

  test("with an account set, only a payment from that account counts; with none, any account", () => {
    const other = [txn("p1", "2027-01-04", 4500, "Northgate Fitness", "rewards-card")];
    expect(expectedForMonth([gym({ accountId: "checking" })], inputs("2027-01", "2027-01-03", other))[0].status).toBe("upcoming");
    expect(expectedForMonth([gym({ accountId: "rewards-card" })], inputs("2027-01", "2027-01-03", other))[0].status).toBe("paid");
    expect(expectedForMonth([gym()], inputs("2027-01", "2027-01-03", other))[0].status).toBe("paid");
  });

  test("money in or a transfer is never the payment", () => {
    const refund = { ...txn("r1", "2027-01-04", 4500), amountCents: 4500 };
    const transfer = { ...txn("t1", "2027-01-04", 4500), isTransfer: true };
    expect(expectedForMonth([gym()], inputs("2027-01", "2027-01-03", [refund, transfer]))[0].status).toBe("upcoming");
  });

  test("once its day has passed with no payment it is not seen yet; on its day it is still upcoming", () => {
    expect(expectedForMonth([gym()], inputs("2027-01", "2027-01-06"))[0]).toMatchObject({ status: "not-seen", date: "2027-01-05", amountCents: 4500 });
    expect(expectedForMonth([gym()], inputs("2027-01", "2027-01-05"))[0].status).toBe("upcoming");
  });
});

describe("once the recurring finder has a series for it", () => {
  const monthly = ["2027-01-04", "2027-02-04", "2027-03-04"].map((d, i) => txn(`s${i}`, d, 4500));

  test("it no longer shows, so nothing is counted twice", () => {
    const series = detectRecurring(monthly, {}, "2027-03-10");
    expect(series).toHaveLength(1);
    expect(coveredBySeries(gym(), series, NO_RENAMES)).toBe(true);
    expect(expectedForMonth([gym()], inputs("2027-03", "2027-03-10", monthly, series))).toEqual([]);
  });

  test("another charge from the same store does not hide it: a yearly one, or a monthly one already paid at another price", () => {
    const store = (dates: string[], cents: number) => dates.map((d, i) => txn(`o${i}`, d, cents));
    const later = gym({ createdAt: "2027-03-05T12:00:00.000Z", startMonth: "2027-03", dayOfMonth: 20 });
    const yearly = detectRecurring(store(["2025-02-10", "2026-02-10", "2027-02-10"], 12000), {}, "2027-03-10");
    expect(yearly.map((s) => s.cadence)).toEqual(["annual"]);
    expect(coveredBySeries(later, yearly, NO_RENAMES)).toBe(false);
    const otherPlan = detectRecurring(store(["2027-01-04", "2027-02-04", "2027-03-04"], 12000), {}, "2027-03-10");
    expect(otherPlan.map((s) => s.cadence)).toEqual(["monthly"]);
    expect(coveredBySeries(later, otherPlan, NO_RENAMES)).toBe(false);
  });

  test("a monthly series begun after it was added hides it even when the amount entered was off", () => {
    const series = detectRecurring(["2027-01-04", "2027-02-04", "2027-03-04"].map((d, i) => txn(`g${i}`, d, 6000)), {}, "2027-03-10");
    expect(coveredBySeries(gym(), series, NO_RENAMES)).toBe(true);
  });

  test("a series on another account does not hide one set to its own account", () => {
    const series = detectRecurring(monthly, {}, "2027-03-10");
    expect(coveredBySeries(gym({ accountId: "rewards-card" }), series, NO_RENAMES)).toBe(false);
    expect(coveredBySeries(gym({ accountId: "checking" }), series, NO_RENAMES)).toBe(true);
  });

  test("a series for another name does not hide it", () => {
    const other = ["2027-01-04", "2027-02-04", "2027-03-04"].map((d, i) => txn(`o${i}`, d, 4500, "Harbor Water Co"));
    expect(expectedForMonth([gym()], inputs("2027-03", "2027-03-10", other))).toHaveLength(1);
  });
});

describe("the month's totals", () => {
  test("a paid one adds to Paid, the others to Remaining due, and Expected is both", () => {
    const water = ["2026-11-02", "2026-12-02", "2027-01-02"].map((d, i) => txn(`w${i}`, d, 4810, "Harbor Water Co"));
    const paidGym = txn("g1", "2027-01-04", 4500);
    const all = [...water, paidGym];
    const series = detectRecurring(all, {}, "2027-01-10");
    const month = recurringMonth(series, "2027-01", "2027-01-10");
    const items = expectedForMonth([gym(), gym({ id: 2, label: "Brightline Phone", amountCents: 8500, dayOfMonth: 20 })], inputs("2027-01", "2027-01-10", all, series));
    expect(month).toMatchObject({ paidCents: 4810, remainingCents: 0 });
    expect(withExpected(month, items)).toEqual({ paidCents: 4810 + 4500, remainingCents: 8500, expectedCents: 4810 + 4500 + 8500 });
  });

  test("a not-seen-yet one still counts as due", () => {
    const month = recurringMonth([], "2027-01", "2027-01-20");
    expect(withExpected(month, expectedForMonth([gym()], inputs("2027-01", "2027-01-20"))).remainingCents).toBe(4500);
  });
});

describe("what the form may save", () => {
  const ok = { label: " Northgate Fitness ", amountCents: 4500, planningCategory: "Memberships", accountId: null, firstPayment: "2027-01-05" };

  test("a first payment date is kept as its month and day", () => {
    expect(validateExpectedCharge(ok)).toEqual({ label: "Northgate Fitness", amountCents: 4500, planningCategory: "Memberships", accountId: null, dayOfMonth: 5, startMonth: "2027-01" });
  });

  test("each missing or wrong field is refused in plain words", () => {
    expect(validateExpectedCharge({ ...ok, label: " " })).toBe("Name the charge, as it will show on your statement.");
    expect(validateExpectedCharge({ ...ok, amountCents: 0 })).toBe("Enter an amount above zero, like 45 or 45.00.");
    expect(validateExpectedCharge({ ...ok, amountCents: 45.5 })).toBe("Enter an amount above zero, like 45 or 45.00.");
    expect(validateExpectedCharge({ ...ok, planningCategory: "" })).toBe("Pick a budget line.");
    expect(validateExpectedCharge({ ...ok, accountId: " " })).toBe("Pick an account, or leave Paid from empty for any account.");
    expect(validateExpectedCharge({ ...ok, firstPayment: "2027-02-30" })).toBe("Pick the date of the first payment.");
  });

  test("ordinal days read as people say them", () => {
    expect([1, 2, 3, 4, 5, 11, 12, 13, 21, 22, 23, 31].map(ordinalDay)).toEqual(["1st", "2nd", "3rd", "4th", "5th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st"]);
  });
});
