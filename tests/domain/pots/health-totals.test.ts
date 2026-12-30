// tests/domain/pots/health-totals.test.ts
//
// The HSA's readings checked through the totals a person sees, not through classify: the rollup
// (Reports, budget suggestions, a saved snapshot), the Budget's year view, the spending report
// (`skl spending`), and Reports' entries. Each case is prepared three ways: as a screen does, as the
// saved snapshot does (no mapping), and through prepareForRollup. Invented accounts and rows.
import { describe, expect, test } from "vitest";
import { prepareForRollup, prepareTransactions } from "../../../src/domain/pipeline";
import { rollupMonthly } from "../../../src/domain/rollups";
import { buildYearView } from "../../../src/domain/budget-year";
import { buildSpendingReport } from "../../../src/domain/spending-report";
import { reportEntries } from "../../../src/domain/report-view";
import { toRows } from "../../../src/domain/transactions-view";
import { DEFAULT_SALARY_ASSUMPTIONS } from "../../../src/domain/salary";
import { MAASER_CATEGORY } from "../../../src/domain/maaser-pot";
import {
  NO_HEALTH_POT, healthAccountIds, healthInputFrom, healthInputOf, healthLedger, stampHealthAccounts, type HealthInput, type HealthPot,
} from "../../../src/domain/pots/health-pot";
import type { Account, NormalizedTxn } from "../../../src/domain/types";
import type { Plan } from "../../../src/domain/plan-types";

function account(id: string, extra: Partial<Account> = {}): Account {
  return { id, name: `Toy ${id}`, type: null, institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me", ...extra };
}
const accounts: Account[] = [account("hsa"), account("chk"), account("card"), account("pot", { maaserPot: true }), account("pcard", { includeInSpend: false, owner: "partner" })];
const stored = [{ accountId: "hsa", current: true }];
const pot: HealthPot = { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"] };
const inputFor = (mapping: Record<string, string>) => healthInputFrom(accounts, pot, stored, mapping);
const today = "2026-06-30";
const plan: Plan = { id: "plan-2026", name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", createdAt: "2025-12-01" };
const lines = [{ planId: plan.id, planningCategory: "Medical", period: null, amountCents: 10000 }];

function row(id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null, extra: Partial<NormalizedTxn> = {}): NormalizedTxn {
  return { sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null, ...extra };
}
const baseRows = [row("gro", "card", "2026-03-05", -4000, "Groceries"), row("med", "card", "2026-03-08", -3000, "Medical")];

type Way = "screen" | "snapshot" | "rollup";
const WAYS: Way[] = ["screen", "snapshot", "rollup"];

function prepare(way: Way, rows: NormalizedTxn[], mapping: Record<string, string>, h: HealthInput, accts: Account[] = accounts) {
  if (way === "screen") return prepareTransactions(rows, { rules: [], adjustments: [], accounts: accts, mapping, health: h });
  if (way === "snapshot") return prepareTransactions(rows, { rules: [], adjustments: [], accounts: accts, health: h });
  return prepareForRollup(rows, [], accts, mapping, h);
}

function views(way: Way, rows: NormalizedTxn[], mapping: Record<string, string> = {}, h: HealthInput = inputFor(mapping)) {
  const prepared = prepare(way, rows, mapping, h);
  const inputs = { prepared, accounts, mapping, lines, changes: [], bigMonths: [], notes: [], settings: [], salary: DEFAULT_SALARY_ASSUMPTIONS };
  return {
    prepared,
    rollups: rollupMonthly(prepared, accounts, mapping),
    year: buildYearView({ ...inputs, plan, today }),
    report: buildSpendingReport({ ...inputs, plan, year: "2026", today }),
    reportNoPlan: buildSpendingReport({ ...inputs, plan: null, year: "2026", today }),
    entries: reportEntries(prepared, accounts, mapping, "expense"),
  };
}
type Views = ReturnType<typeof views>;

const marchIndex = 2;
const spendingRows = (v: Views) => v.year.sections.filter((s) => s.id !== "income").flatMap((s) => s.rows);
/** Each view's spending total for 2026-03 (every row in these cases is dated March, so the spending report's total is March's). */
function march(v: Views) {
  return {
    rollup: v.rollups.filter((r) => r.kind === "expense" && r.period === "2026-03").reduce((s, r) => s + r.amountCents, 0),
    year: spendingRows(v).reduce((s, r) => s + (r.cells[marchIndex].cents ?? 0), 0),
    report: v.report.totals.spentCents,
    reportNoPlan: v.reportNoPlan.totals.spentCents,
    entries: v.entries.filter((e) => e.date.startsWith("2026-03")).reduce((s, e) => s + e.cents, 0),
  };
}
const all = (n: number) => ({ rollup: n, year: n, report: n, reportNoPlan: n, entries: n });
const lineOf = (v: Views, name: string, side: "spending" | "income" = "spending") =>
  (side === "income" ? v.year.sections.filter((s) => s.id === "income").flatMap((s) => s.rows) : spendingRows(v)).find((r) => r.line === name);

test("the base rows tie out", () => {
  for (const way of WAYS) expect(march(views(way, baseRows))).toEqual(all(7000));
});

describe("paid straight from the HSA", () => {
  for (const [category, name] of [["Investing", "paid straight under a saving name is the same spending on every total"], ["Paychecks", "paid straight under an income name"]] as const) {
    test(name, () => {
      const rows = [...baseRows, row("s", "hsa", "2026-03-10", -2500, category)];
      for (const way of WAYS) {
        const v = views(way, rows);
        expect(v.rollups).toContainEqual(expect.objectContaining({ period: "2026-03", planningCategory: "Uncategorized", kind: "expense", amountCents: 2500 }));
        expect(v.rollups.some((r) => r.kind === "saving")).toBe(false);
        expect(v.rollups.some((r) => r.kind === "income")).toBe(false);
        expect(lineOf(v, "Uncategorized")!.cells[marchIndex].cents).toBe(2500);
        expect(lineOf(v, category, "income")).toBeUndefined();
        expect(v.report.lines.find((l) => l.line === "Uncategorized")!.spentCents).toBe(2500);
        expect(v.reportNoPlan.lines.find((l) => l.line === "Uncategorized")!.spentCents).toBe(2500);
        expect(v.entries).toContainEqual(expect.objectContaining({ date: "2026-03-10", category: "Uncategorized", cents: 2500 }));
        expect(march(v)).toEqual(all(9500));
      }
      if (category === "Investing") {
        for (const way of WAYS) {
          const v = views(way, rows, {}, NO_HEALTH_POT);
          expect(v.rollups).toContainEqual(expect.objectContaining({ planningCategory: "Investing", kind: "saving", amountCents: 2500 }));
          expect(march(v)).toEqual(all(7000));
        }
      }
    });
  }

  test("paid straight under Medical stays on Medical", () => {
    const rows = [...baseRows, row("s", "hsa", "2026-03-10", -2500, "Medical")];
    for (const way of WAYS) {
      const v = views(way, rows);
      expect(v.rollups).toContainEqual(expect.objectContaining({ period: "2026-03", planningCategory: "Medical", kind: "expense", amountCents: 5500 }));
      expect(lineOf(v, "Medical")!.cells[marchIndex].cents).toBe(5500);
      expect(v.report.lines.find((l) => l.line === "Medical")!.spentCents).toBe(5500);
      expect(march(v)).toEqual(all(9500));
      const ledger = healthLedger({ prepared: v.prepared, accounts, pot, limits: [], marks: [], today })!;
      expect(ledger.medicalCents).toBe(3000);
      expect(ledger.paidStraightCents).toBe(2500);
    }
  });
});

test("interest mapped to a saving name is investment income on every total", () => {
  const mapping = { Interest: "Investing" };
  const rows = [...baseRows, row("i", "hsa", "2026-03-31", 130, "Interest")];
  for (const way of WAYS) {
    const v = views(way, rows, mapping);
    expect(v.rollups).toContainEqual(expect.objectContaining({ period: "2026-03", planningCategory: "Interest", kind: "investment_income", amountCents: 130 }));
    expect(v.rollups.some((r) => r.kind === "saving")).toBe(false);
    expect(lineOf(v, "Interest", "income")!.cells[marchIndex].cents).toBe(130);
    expect(march(v)).toEqual(all(7000));
  }
});

describe("a payment from the charity pot's account filed under Medical is giving only", () => {
  const giving = row("g", "pot", "2026-03-12", -3000, "Medical");
  const rows = [...baseRows, giving];
  const sumOf = (r: ReturnType<typeof rollupMonthly>, name: string) => r.filter((x) => x.planningCategory === name && x.kind === "expense").reduce((s, x) => s + x.amountCents, 0);

  test("with the charity pot on", () => {
    for (const way of WAYS) {
      const v = views(way, rows);
      expect(v.prepared.find((t) => t.sourceTransactionId === "g")!.healthRole).toBeUndefined();
      expect(sumOf(v.rollups, MAASER_CATEGORY)).toBe(3000);
      expect(sumOf(v.rollups, "Medical")).toBe(3000);
      expect(healthLedger({ prepared: v.prepared, accounts, pot, limits: [], marks: [], today })!.medicalCents).toBe(3000);
      const shown = toRows(v.prepared, accounts, {}).find((r) => r.txn.sourceTransactionId === "g")!;
      expect(shown.maaserRole).toBe("gift");
      expect(shown.needsCategory).toBe(false);
    }
  });

  test("with the charity pot off, the stored flag still keeps the row out of the HSA", () => {
    // The corner Help names: with the charity pot off, a screen shows this payment on Medical
    // while the HSA leaves it out, so there the screen's Medical line is 3,000 above the HSA's total.
    const health = inputFor({});
    const ids = healthAccountIds(accounts, true, stored);
    const shown = stampHealthAccounts(accounts, ids, pot.categories, new Set(["pot"])).map((a) => (a.id === "pot" ? { ...a, maaserPot: false } : a));
    expect(healthInputOf(shown, {})).toEqual(health);
    for (const way of WAYS) {
      for (const [list, h] of [[accounts, health], [shown, healthInputOf(shown, {})]] as const) {
        const prepared = prepare(way, rows, {}, h, list);
        expect(prepared.find((t) => t.sourceTransactionId === "g")!.healthRole).toBeUndefined();
        expect(healthLedger({ prepared, accounts: list, pot, limits: [], marks: [], today })!.medicalCents).toBe(3000);
        const without = prepare(way, rows, {}, NO_HEALTH_POT, list);
        expect(rollupMonthly(prepared, list, {})).toEqual(rollupMonthly(without, list, {}));
      }
      const onStored = rollupMonthly(prepare(way, rows, {}, health), accounts, {});
      expect(sumOf(onStored, MAASER_CATEGORY)).toBe(3000);
      expect(sumOf(onStored, "Medical")).toBe(3000);
      const onShown = rollupMonthly(prepare(way, rows, {}, health, shown), shown, {});
      expect(sumOf(onShown, MAASER_CATEGORY)).toBe(0);
      expect(sumOf(onShown, "Medical")).toBe(6000);
    }
  });
});

test("medical spending on an account that is not counted", () => {
  const rows = [...baseRows, row("pc", "pcard", "2026-03-14", -3000, "Medical")];
  for (const way of WAYS) {
    const v = views(way, rows);
    expect(v.prepared.find((t) => t.sourceTransactionId === "pc")!.healthRole).toBeUndefined();
    expect(v.rollups.filter((r) => r.planningCategory === "Medical").reduce((s, r) => s + r.amountCents, 0)).toBe(3000);
    expect(lineOf(v, "Medical")!.cells[marchIndex].cents).toBe(3000);
    expect(v.report.lines.find((l) => l.line === "Medical")!.spentCents).toBe(3000);
    expect(healthLedger({ prepared: v.prepared, accounts, pot, limits: [], marks: [], today })!.medicalCents).toBe(3000);
  }
});

test("the ledger's medical total ties to its lines", () => {
  const rows = [
    ...baseRows,
    row("den", "card", "2026-04-02", -4000, "Dental"),
    row("ref", "card", "2026-04-20", 1000, "Medical"),
    row("g", "pot", "2026-03-12", -3000, "Medical"),
    row("pc", "pcard", "2026-03-14", -3000, "Medical"),
  ];
  for (const way of WAYS) {
    const v = views(way, rows);
    const ledger = healthLedger({ prepared: v.prepared, accounts, pot, limits: [], marks: [], today })!;
    expect(ledger.medicalCents).toBe(6000);
    const cells = ["Medical", "Dental"].flatMap((name) => lineOf(v, name)!.cells.slice(0, 6).map((c) => c.cents ?? 0));
    expect(cells.reduce((s, c) => s + c, 0)).toBe(ledger.medicalCents);
  }
});
