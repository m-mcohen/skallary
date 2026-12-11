import { describe, expect, test } from "vitest";
import { recurringTabFor, seriesForTab } from "../../src/domain/recurring-tabs";
import { recurringMonth } from "../../src/domain/recurring-month";
import type { Cadence, RecurringSeries } from "../../src/domain/recurring";

test("weekly, every-two-weeks and monthly charges are Monthly; quarterly and yearly are Yearly", () => {
  expect((["weekly", "biweekly", "monthly"] as Cadence[]).map(recurringTabFor)).toEqual(["monthly", "monthly", "monthly"]);
  expect((["quarterly", "annual"] as Cadence[]).map(recurringTabFor)).toEqual(["yearly", "yearly"]);
});

const make = (label: string, cadence: Cadence, lastSeen: string, cents: number): RecurringSeries => ({
  key: label, accountId: "a1", label, cadence, lastSeen, typicalAmountCents: -cents, occurrenceCount: 3, nextExpected: lastSeen,
  planningCategory: "Toy", source: "found", charges: [{ date: lastSeen, amountCents: cents }],
} as unknown as RecurringSeries);

describe("splitting the list changes no total", () => {
  const all = [
    make("Weekly toy", "weekly", "2026-09-03", 1000), make("Biweekly toy", "biweekly", "2026-09-04", 2000),
    make("Monthly toy", "monthly", "2026-08-20", 3000), make("Quarterly toy", "quarterly", "2026-06-25", 40000),
    make("Yearly toy", "annual", "2025-09-25", 500000), make("Yearly toy next month", "annual", "2025-10-05", 7000),
  ];
  test("every charge lands on exactly one tab", () => {
    const monthly = seriesForTab(all, "monthly");
    const yearly = seriesForTab(all, "yearly");
    expect(monthly.length + yearly.length).toBe(all.length);
    expect(new Set([...monthly, ...yearly]).size).toBe(all.length);
    expect(yearly.map((s) => s.label)).toEqual(["Quarterly toy", "Yearly toy", "Yearly toy next month"]);
  });
  test.each(["2026-08", "2026-09", "2026-10"])("the %s month's expected, paid and remaining add up to the unsplit month", (month) => {
    const whole = recurringMonth(all, month, "2026-09-10");
    const a = recurringMonth(seriesForTab(all, "monthly"), month, "2026-09-10");
    const b = recurringMonth(seriesForTab(all, "yearly"), month, "2026-09-10");
    expect(a.expectedCents + b.expectedCents).toBe(whole.expectedCents);
    expect(a.paidCents + b.paidCents).toBe(whole.paidCents);
    expect(a.remainingCents + b.remainingCents).toBe(whole.remainingCents);
    expect(a.items.length + b.items.length).toBe(whole.items.length);
  });
});
