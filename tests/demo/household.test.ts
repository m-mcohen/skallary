import { describe, expect, it } from "vitest";
import { ACCOUNT_IDS, DEMO, DEMO_END_MONTH, DEMO_HSA_ACCOUNT_ID, DEMO_HSA_PAYBACK_CENTS, buildDemo } from "../../demo/household.js";
import { healthInputFrom, healthLedger } from "../../src/domain/pots/health-pot.js";
import { prepareTransactions } from "../../src/domain/pipeline.js";
import { demoReviewRowIds } from "../demo.js";

/** The invented account tails. Written out here, not imported, so a changed tail fails. */
const INVENTED_TAILS = ["0101", "0202", "0303", "0404", "0505", "0606", "0707"];

describe("the demo household", () => {
  it("is the same every time it is built", () => {
    expect(buildDemo()).toEqual(buildDemo());
  });

  it("has only whole-dollar or 50-cent transaction amounts", () => {
    expect(DEMO.transactions.length).toBeGreaterThan(0);
    expect(DEMO.transactions.filter((t) => t.amountCents % 50 !== 0)).toEqual([]);
  });

  it("uses only the invented account tails", () => {
    for (const a of DEMO.accounts) {
      expect(INVENTED_TAILS).toContain(a.tail);
      for (const digits of a.account.name.match(/\d{4}/g) ?? []) expect(INVENTED_TAILS).toContain(digits);
    }
  });

  it("names its charity pot Charity", () => {
    expect(DEMO.pot.name).toBe("Charity");
  });
});

const monthsOf = (txns: { date: string }[]) => [...new Set(txns.map((t) => t.date.slice(0, 7)))].sort();
const inMonths = (months: string[]) => DEMO.transactions.filter((t) => months.includes(t.date.slice(0, 7)));
const EARLIER = ["2024-11", "2024-12", "2025-01", "2025-02", "2025-03", "2025-04", "2025-05", "2025-06", "2025-07", "2025-08", "2025-09", "2025-10"];
const NEWER = ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
/** The one row a shop posts each month in a block (rent, child care, internet, the phone). */
const monthlyCost = (merchant: string, months: string[]) => inMonths(months).filter((t) => t.merchant === merchant).map((t) => -t.amountCents);

describe("two years of history", () => {
  it("builds_24_months_ending_at_the_requested_month", () => {
    expect(DEMO.months).toBe(24);
    expect(DEMO.firstMonth).toBe("2024-11");
    expect(monthsOf(DEMO.transactions)).toHaveLength(24);
    const later = buildDemo({ endMonth: "2027-02" });
    expect(later.firstMonth).toBe("2025-03");
    expect(monthsOf(later.transactions)).toHaveLength(24);
    expect(monthsOf(later.transactions).at(-1)).toBe("2027-02");
    expect(buildDemo()).toEqual(buildDemo());
    expect(new Set(DEMO.transactions.map((t) => t.sourceTransactionId)).size).toBe(DEMO.transactions.length);
  });

  it("keeps_the_pinned_test_end_month", () => {
    expect(DEMO_END_MONTH).toBe("2026-10");
    expect(monthsOf(DEMO.transactions).at(-1)).toBe("2026-10");
    expect(monthsOf(DEMO.transactions)).toEqual([...EARLIER, ...NEWER]);
  });

  it("has_a_raise_and_modest_price_drift_between_years", () => {
    const pay = (months: string[]) => [...new Set(inMonths(months).filter((t) => t.sourceCategory === "Paychecks").map((t) => t.amountCents))];
    const [older, newer] = [pay(EARLIER), pay(NEWER)];
    expect(older).toHaveLength(1);
    expect(newer).toEqual([DEMO.salary.takeHomePerPaycheckCents]);
    expect(older[0]).toBeLessThan(newer[0]);
    // A raise of a few percent, not a jump.
    expect(newer[0] / older[0]).toBeGreaterThan(1.01);
    expect(newer[0] / older[0]).toBeLessThan(1.08);
    // The saved current salary is the newer pay, from the first month of history.
    expect(DEMO.salary.current).toMatchObject({ kind: "gross", grossAnnualCents: 9_600_000, fromPeriod: "2024-11" });
    // Costs that recur every month rise by about 3 percent a year.
    for (const merchant of ["Maple Court Apartments", "Little Acorns Daycare", "Fiberlane Internet", "Brightwave Mobile", "Netflix"]) {
      const [a, b] = [monthlyCost(merchant, EARLIER), monthlyCost(merchant, NEWER)];
      expect(new Set(a).size, merchant).toBe(1);
      expect(new Set(b).size, merchant).toBe(1);
      expect(b[0] / a[0], merchant).toBeGreaterThan(1.01);
      expect(b[0] / a[0], merchant).toBeLessThan(1.06);
    }
    // Everyday amounts stay in 50-cent steps, whatever the block.
    expect(DEMO.transactions.filter((t) => t.amountCents % 50 !== 0)).toEqual([]);
    // A transfer is the same both years, and both legs are always there.
    const savings = (months: string[]) => inMonths(months).filter((t) => t.merchant === "Transfer to Rainy Day Savings").map((t) => Math.abs(t.amountCents));
    expect(new Set([...savings(EARLIER), ...savings(NEWER)])).toEqual(new Set([20_000]));
    expect(inMonths([...EARLIER, ...NEWER]).filter((t) => t.isTransfer && t.merchant === "Transfer to Rainy Day Savings")).toHaveLength(48);
  });
});

describe("charity without a pot account", () => {
  it("has no pot account and gives from checking and a card", () => {
    expect(DEMO.pot.accountId).toBeNull();
    expect(DEMO.accounts.some((a) => a.account.maaserPot)).toBe(false);
    expect(DEMO.accounts).toHaveLength(6);
    const gifts = DEMO.transactions.filter((t) => t.sourceCategory === "Charity");
    expect(gifts.length).toBeGreaterThan(0);
    expect(new Set(gifts.map((t) => t.accountId))).toEqual(new Set([ACCOUNT_IDS.checking, ACCOUNT_IDS.alexCard]));
    // The larger December gift is the card's; the monthly gift is checking's.
    expect(gifts.filter((t) => t.accountId === ACCOUNT_IDS.alexCard).every((t) => t.date.slice(5, 7) === "12")).toBe(true);
    expect(gifts.filter((t) => t.accountId === ACCOUNT_IDS.checking)).toHaveLength(24);
    expect(DEMO.transactions.some((t) => t.merchant === "Set aside for Charity")).toBe(false);
  });

  it("points every row and every transfer at an account the sample has", () => {
    const ids = new Set(DEMO.accounts.map((a) => a.account.id));
    expect(DEMO.transactions.filter((t) => !ids.has(t.accountId))).toEqual([]);
    // Each transfer has two legs, one in and one out, the same day and amount.
    const legs = new Map<string, number[]>();
    for (const t of DEMO.transactions.filter((t) => t.isTransfer)) legs.set(`${t.date}|${t.merchant}`, [...(legs.get(`${t.date}|${t.merchant}`) ?? []), t.amountCents]);
    for (const [key, amounts] of legs) expect(amounts.reduce((a, b) => a + b, 0), key).toBe(0);
  });

  it("uses Gasoline and Utilities, and files water as Water", () => {
    const categories = new Set(DEMO.transactions.map((t) => t.sourceCategory));
    expect(categories).toContain("Gasoline");
    expect(categories).toContain("Utilities");
    expect(categories).not.toContain("Gas");
    expect(categories).not.toContain("Gas & Electric");
    const lines = DEMO.budgetLines.map((l) => l.planningCategory);
    expect(lines).toEqual(expect.arrayContaining(["Gasoline", "Utilities", "Water"]));
    expect(lines).not.toContain("Gas");
    expect(lines).not.toContain("Gas & Electric");
    expect(DEMO.transactions.filter((t) => t.merchant === "Clearwater Power & Light").every((t) => t.sourceCategory === "Utilities")).toBe(true);
  });
});

describe("the rows with no category", () => {
  it("has ten of them: eight in the latest month and two older", () => {
    const blank = DEMO.transactions.filter((t) => !t.sourceCategory);
    expect(blank.map((t) => t.sourceTransactionId).sort()).toEqual(demoReviewRowIds().sort());
    expect(blank).toHaveLength(10);
    expect(blank.filter((t) => t.date.startsWith("2026-10"))).toHaveLength(8);
    expect(blank.filter((t) => !t.date.startsWith("2026-10"))).toHaveLength(2);
    expect(blank.every((t) => !t.isTransfer && t.amountCents < 0)).toBe(true);
    // Each is on a card, so the card payments next month stay the sum of the card's charges.
    expect(blank.every((t) => [ACCOUNT_IDS.alexCard, ACCOUNT_IDS.samCard].includes(t.accountId as never))).toBe(true);
  });

  it("keeps all eight latest rows when a sample is built in the first days of a month", () => {
    const early = buildDemo({ endMonth: "2026-12", through: "2026-12-02" });
    const blank = early.transactions.filter((t) => !t.sourceCategory);
    expect(blank).toHaveLength(10);
    expect(blank.filter((t) => t.date.startsWith("2026-12"))).toHaveLength(8);
    expect(blank.every((t) => t.date <= "2026-12-02")).toBe(true);
    expect(early.transactions.every((t) => t.date <= "2026-12-02")).toBe(true);
  });
});

describe("the HSA, only when asked for", () => {
  const base = { endMonth: "2026-10", through: "2026-10-20" };

  it("changes nothing by default", () => {
    expect(buildDemo(base)).toEqual(buildDemo({ ...base, hsa: false }));
    const plain = buildDemo(base);
    expect(plain.hsa).toBeUndefined();
    expect(plain.accounts.map((a) => a.account.id)).not.toContain(DEMO_HSA_ACCOUNT_ID);
    expect(plain.transactions.some((t) => t.accountId === DEMO_HSA_ACCOUNT_ID || t.sourceTransactionId.startsWith("demo-hsa"))).toBe(false);
  });

  it("adds one account, its own rows and the payback's checking leg, and a ledger that reads them", () => {
    const off = buildDemo(base);
    const on = buildDemo({ ...base, hsa: true });
    expect(on.accounts.length).toBe(off.accounts.length + 1);
    expect(on.accounts.map((a) => a.account.id)).toContain(DEMO_HSA_ACCOUNT_ID);
    const before = new Set(off.transactions.map((t) => t.sourceTransactionId));
    const added = on.transactions.filter((t) => !before.has(t.sourceTransactionId));
    expect(added.length).toBeGreaterThan(0);
    const checkingLegs = added.filter((t) => t.accountId !== DEMO_HSA_ACCOUNT_ID);
    expect(checkingLegs).toHaveLength(1);
    expect(checkingLegs[0]).toMatchObject({ accountId: ACCOUNT_IDS.checking, amountCents: DEMO_HSA_PAYBACK_CENTS });
    // Every row the plain build has is still there, unchanged.
    expect(on.transactions.filter((t) => before.has(t.sourceTransactionId))).toEqual(off.transactions);

    const hsa = on.hsa!;
    expect(hsa).toMatchObject({ on: true, name: "HSA", startMonth: on.firstMonth, categories: ["Medical", "Dental"], limitCents: 400_000, accountId: DEMO_HSA_ACCOUNT_ID });
    const accounts = on.accounts.map((a) => a.account);
    const mapping = Object.fromEntries([...new Set(on.transactions.map((t) => t.sourceCategory ?? "Uncategorized"))].map((c) => [c, c]));
    const health = healthInputFrom(accounts, hsa, [{ accountId: hsa.accountId, current: true }], mapping);
    const prepared = prepareTransactions(on.transactions, { rules: [], adjustments: [], accounts, mapping, health });
    const shown = accounts.map((a) => (a.id === hsa.accountId ? { ...a, healthPot: true, healthPotCurrent: true } : a));
    const ledger = healthLedger({ prepared, accounts: shown, pot: hsa, limits: [{ year: 2026, limitCents: hsa.limitCents, confirmed: true }], marks: [], today: base.through })!;
    expect(ledger.depositsCents).toBeGreaterThan(0);
    // Medical spending since the start: every row filed under a ticked line on a counted account.
    const medical = on.transactions
      .filter((t) => t.date >= `${hsa.startMonth}-01` && t.amountCents < 0 && hsa.categories.includes(t.sourceCategory ?? ""))
      .reduce((sum, t) => sum - t.amountCents, 0);
    expect(medical).toBeGreaterThan(0);
    expect(ledger.medicalCents).toBe(medical);
    expect(ledger.paidBackCents).toBe(DEMO_HSA_PAYBACK_CENTS);
    expect(ledger.notYetPaidBackCents).toBe(medical - DEMO_HSA_PAYBACK_CENTS);
  });
});
