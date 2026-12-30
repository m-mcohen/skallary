// tests/domain/pots/health-readers.test.ts
//
// The places that read a row's flags without classify, and the two that work out a line name from
// a row's own category, read the HSA's role. One behavior test per reader, and two source tests that
// fail when a new file starts reading a row's flags or working out its line by itself. Invented data.
import { afterEach, describe, expect, test, vi } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { prepareForRollup, prepareTransactions } from "../../../src/domain/pipeline";
import { classify } from "../../../src/domain/dedup";
import { projectYearlyCosts, type YearlyBill } from "../../../src/domain/yearly-costs";
import { toRows } from "../../../src/domain/transactions-view";
import { detectRecurring } from "../../../src/domain/recurring";
import { proposeBills } from "../../../src/domain/yearly-proposals";
import { rollupMonthly } from "../../../src/domain/rollups";
import { renameMap } from "../../../src/domain/merchants";
import { NO_HEALTH_POT, healthInputFrom, healthLedger, type HealthInput } from "../../../src/domain/pots/health-pot";
import type { Account, NormalizedTxn } from "../../../src/domain/types";
import type { TransactionAdjustment } from "../../../src/domain/adjustments";

function account(id: string): Account {
  return { id, name: `Toy ${id}`, type: null, institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" };
}
const accounts = [account("hsa"), account("chk"), account("card")];
const pot = { on: true, name: "HSA", startMonth: "2025-01", categories: ["Medical", "Dental"] };
const health = healthInputFrom(accounts, pot, [{ accountId: "hsa", current: true }], {});
const today = "2026-06-30";

function row(id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null, extra: Partial<NormalizedTxn> = {}): NormalizedTxn {
  return { sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null, ...extra };
}
const recategorize = (id: string, toCategory: string): TransactionAdjustment => ({ matchKind: "id", sourceTransactionId: id, action: "recategorize", toCategory });
const prep = (rows: NormalizedTxn[], h: HealthInput, adjustments: TransactionAdjustment[] = []) =>
  prepareTransactions(rows, { rules: [], adjustments, accounts, mapping: {}, health: h });
const byId = (rows: NormalizedTxn[], id: string) => rows.find((t) => t.sourceTransactionId === id)!;

const clinicBill: YearlyBill = { id: 1, planningCategory: "Medical", label: "Clinic", payeeKey: "toy clinic", accountId: null, amountCents: 1500, months: ["03"], createdAt: "2025-01-05", archivedAt: null };
const project = (txns: NormalizedTxn[], bill: YearlyBill = clinicBill) => projectYearlyCosts({
  from: "2026-01", to: "2026-12", today, bills: [bill], terms: [], events: [], raises: [], holidays: [], calendars: [],
  txns, accounts, renames: renameMap([]),
});
const paybackRows = [
  row("pb", "hsa", "2026-03-10", -1500, null, { payee: "Toy Clinic" }),
  row("pb-leg", "chk", "2026-03-10", 1500, null, { payee: "Toy Clinic" }),
];
const straight = row("st", "hsa", "2026-03-12", -2500, "Medical", { payee: "Toy Clinic" });

test("a payback is not a yearly bill payment", () => {
  const corrected = [recategorize("pb", "Medical")];
  expect(project(prep(paybackRows, health, corrected)).yearlyTxnIds).toEqual([]);
  expect(project(prep(paybackRows, NO_HEALTH_POT, corrected)).yearlyTxnIds).toEqual(["pb"]);
});

test("money paid straight from the HSA can still be a bill payment", () => {
  const bill = { ...clinicBill, amountCents: 2500 };
  const prepared = prep([straight], health);
  expect(project(prepared, bill).yearlyTxnIds).toEqual(["st"]);
  const bucketed = prepared.map((t) => ({ ...t, savingBucket: "Investing" }));
  expect(project(bucketed, bill).yearlyTxnIds).toEqual(["st"]);
});

test("a deposit into the HSA does not ask for a category", () => {
  const rows = [row("dep", "hsa", "2026-02-01", 15000, null), row("plain", "card", "2026-02-02", -800, null)];
  const needs = (h: HealthInput) => new Map(toRows(prep(rows, h), accounts, {}).map((r) => [r.txn.sourceTransactionId, r.needsCategory]));
  expect(needs(health).get("dep")).toBe(false);
  expect(needs(NO_HEALTH_POT).get("dep")).toBe(true);
  expect(needs(health).get("plain")).toBe(true);
  expect(needs(NO_HEALTH_POT).get("plain")).toBe(true);
});

describe("the charge list agrees with the matcher", () => {
  let folder: string;
  afterEach(async () => {
    const { openRepo } = await import("../../../server/db/openDb.js");
    openRepo().connection().close();
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  });
  test("on the server", async () => {
    vi.resetModules();
    folder = mkdtempSync(join(tmpdir(), "toy-hsa-charges-"));
    vi.stubEnv("LOCALAPPDATA", folder);
    const { openRepo } = await import("../../../server/db/openDb.js");
    const { potsStore } = await import("../../../src/data/pots.store.js");
    const repo = openRepo();
    repo.upsertAccounts(accounts);
    repo.upsertTransactions([...paybackRows, straight]);
    repo.addTransactionAdjustment(recategorize("pb", "Medical"));
    potsStore(repo.connection()).savePotWithCurrentAccount(
      { id: "hsa", kind: "health", name: "HSA", on: true, startMonth: "2025-01", settings: { categories: ["Medical", "Dental"] } }, "hsa", "t");
    const { yearlyCostsRepository } = await import("../../../server/repositories/yearlyCostsRepository.js");
    const { yearlyCostsService } = await import("../../../server/services/yearlyCostsService.js");
    const { id: _id, createdAt: _c, archivedAt: _a, ...bill } = clinicBill;
    const saved = yearlyCostsRepository().addBill(bill);
    expect(yearlyCostsService(() => new Date(2026, 5, 30, 12)).chargesFor(saved.id).map((c) => c.id)).toEqual(["st"]);
  });
});

describe("the line names the totals use", () => {
  test("a yearly payment straight from the HSA is suggested under the name the totals use", () => {
    const rows = (category: string) => [
      row("e1", "hsa", "2025-03-10", -2500, category, { payee: "Eye Clinic" }),
      row("e2", "hsa", "2026-03-10", -2500, category, { payee: "Eye Clinic" }),
    ];
    const suggest = (prepared: NormalizedTxn[]) =>
      proposeBills({ series: detectRecurring(prepared, {}, today, []), prepared, mapping: {}, choices: [], bills: [], renames: renameMap([]), today });
    const prepared = prep(rows("Investing"), health);
    const found = suggest(prepared);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ label: "Eye Clinic", planningCategory: "Uncategorized", amountCents: 2500, months: ["03"] });
    expect(rollupMonthly(prepared, accounts, {})).toContainEqual({ period: "2026-03", planningCategory: "Uncategorized", kind: "expense", amountCents: 2500 });
    expect(suggest(prep(rows("Investing"), NO_HEALTH_POT))).toEqual([]);
    for (const h of [health, NO_HEALTH_POT]) {
      const medical = suggest(prep(rows("Medical"), h));
      expect(medical).toHaveLength(1);
      expect(medical[0].planningCategory).toBe("Medical");
    }
  });

  test("a repeating payment straight from the HSA carries the totals' name on Recurring", () => {
    const rows = ["2025-09-10", "2025-12-10", "2026-03-10", "2026-06-10"].map((d, i) => row(`q${i}`, "hsa", d, -2500, "Investing", { payee: "Toy Physio" }));
    const read = (h: HealthInput) => {
      const prepared = prep(rows, h);
      const series = detectRecurring(prepared, {}, today, []);
      return { series, proposals: proposeBills({ series, prepared, mapping: {}, choices: [], bills: [], renames: renameMap([]), today }) };
    };
    const withHsa = read(health);
    expect(withHsa.series.map((s) => [s.cadence, s.planningCategory])).toEqual([["quarterly", "Uncategorized"]]);
    expect(withHsa.proposals.map((p) => p.planningCategory)).toEqual(["Uncategorized"]);
    const without = read(NO_HEALTH_POT);
    expect(without.series.map((s) => [s.cadence, s.planningCategory])).toEqual([["quarterly", "Investing"]]);
    expect(without.proposals).toEqual([]);
  });
});

describe("the pass reads the category as filed", () => {
  test("an interest credit a person recategorized is still earnings", () => {
    const credit = row("int", "hsa", "2026-03-31", 130, "Interest");
    const fix = [recategorize("int", "Other")];
    const screen = prep([credit], health, fix);
    const rollup = prepareForRollup([credit], fix, accounts, {}, health);
    for (const prepared of [screen, rollup]) {
      expect(prepared[0].healthRole).toBe("earnings");
      expect(classify(prepared[0], {}).kind).toBe("investment_income");
      const ledger = (rows: NormalizedTxn[]) => healthLedger({ prepared: rows, accounts, pot, limits: [], marks: [], today })!.depositsCents;
      expect(ledger(prepared)).toBe(ledger([]));
    }
    // Filed by a rule, then corrected: the category as the rules filed it is what counts.
    const unfiled = row("int2", "hsa", "2026-03-31", 130, null);
    const rules = [{ id: 1, priority: 1, accountId: "hsa", amountCents: 130, action: "categorize" as const, toCategory: "Interest" }];
    const byRule = prepareTransactions([unfiled], { rules, adjustments: [recategorize("int2", "Other")], accounts, mapping: {}, health });
    expect(byRule[0].healthRole).toBe("earnings");
  });

  test("medical spending is decided in the pass", () => {
    const med = row("m", "card", "2026-02-08", -3000, "Medical");
    expect(prep([med], health)[0].healthRole).toBe("medical");
    expect(prep([med], health, [recategorize("m", "Groceries")])[0].healthRole).toBeUndefined();
    const gro = row("g", "card", "2026-02-09", -3000, "Groceries");
    expect(prep([gro], health, [recategorize("g", "Medical")])[0].healthRole).toBe("medical");
    expect(prep([med], health, [{ matchKind: "id", sourceTransactionId: "m", action: "transfer" }])[0].healthRole).toBeUndefined();
    expect(byId(prep([med], health), "m").sourceCategory).toBe("Medical");
  });
});

const ROOT = join(__dirname, "../../..");
function sourceFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) files.push(relative(ROOT, path).replace(/\\/g, "/"));
    }
  };
  for (const top of ["src", "server", "cli", "scripts", "demo"]) walk(join(ROOT, top));
  return files.sort();
}
const matching = (pattern: RegExp, skipComments = false) => sourceFiles().filter((f) => {
  const text = readFileSync(join(ROOT, f), "utf8");
  if (!skipComments) return pattern.test(text);
  return text.split(/\r?\n/).some((l) => !/^\s*(\/\/|\*)/.test(l) && pattern.test(l));
});

// A new file on this list means a new place is reading a row's flags. Send it through classify or
// rowCountsNowhere, or add it here with the reason it reads rows before they are prepared.
test("no new flag reader", () => {
  const allowed = {
    // Read rows before they are prepared, or prepare them:
    "scripts/starter-coverage.ts": "counts rule coverage over stored rows that were never prepared",
    "src/data/repo.node.ts": "writes the stored flag to the database",
    "src/domain/categorizations.ts": "the flag is on a filing choice a person made, not on a row",
    "src/domain/rules.ts": "learns rules from stored history before rows are prepared",
    "src/domain/pipeline.ts": "drops a feed's transfer label from a card charge, before the rules and the HSA pass run",
    "src/domain/savings.ts": "the saving rule, which runs before the HSA pass and produces the bucket",
    "src/domain/pots/set-aside.ts": "reads the partner on the charity pot's own account, where the HSA gives no role",
    "src/domain/review.ts": "suggests a category to file under from what earlier rows were filed as, like rules.ts",
    "server/services/reviewService.ts": "checks where a filing landed, on rows the review queue already sent through rowCountsNowhere",
    // Hold a decision every reader goes through:
    "src/domain/dedup.ts": "classify itself",
    "src/domain/pots/health-pot.ts": "decides each row's role, and builds the facts the pass reads",
    "src/domain/pots/health-role.ts": "rowCountsNowhere, the flag test that reads the role first",
  };
  expect(matching(/\.(isTransfer|savingBucket|isWash|transferByCorrection|transferPartnerAccountId)\b/)).toEqual(Object.keys(allowed).sort());
});

// A new file here is working out a row's line by itself. Call lineNameOf or classify, or add the
// file with the reason it reads rows before they are prepared.
test("no new raw category reader", () => {
  const allowed = [
    "cli/app-verbs.ts", // records what a row was filed as when skl refiles it
    "demo/sample-bank.ts", // lists the distinct raw categories to map
    "scripts/starter-coverage.ts", // counts rule coverage over stored rows
    "server/services/connectorService.ts", // the review queue's "no category at all" test
    "server/services/mappingBootstrapService.ts", // lists the distinct raw categories to map
    "src/data/repo.node.ts", // writes the stored column
    "src/domain/adjustments.ts", // matches and writes corrections, before the pass
    "src/domain/dedup.ts", // classify and lineNameOf
    "src/domain/pipeline.ts", // drops a feed's transfer label from a card charge, before the rules
    "src/domain/pots/health-pot.ts", // owns the HSA decision: reads the category as filed and as mapped
    "src/domain/review.ts", // suggests a category to file under from what earlier rows were filed as
    "server/services/reviewService.ts", // checks which category a filing landed in
    "src/domain/rules.ts", // files rows by rule, before the pass
    "src/domain/savings.ts", // the wash rule's "is this a return" test, before the pass
    "src/domain/transactions-view.ts", // the needs-a-category test on the row's own cell
    "src/ui/CategoryMappingDialog.tsx", // lists the distinct raw categories to map
  ];
  expect(matching(/\.sourceCategory\b/)).toEqual([...allowed].sort());
  // figures-compare.ts and starter-rename-pairs.ts compare mapping entries with each other, not a row's line.
  expect(matching(/mapping\[/, true)).toEqual([
    "scripts/figures-compare.ts", "scripts/starter-coverage.ts", "server/services/reviewService.ts", "src/domain/dedup.ts",
    "src/domain/pipeline.ts", "src/domain/pots/health-pot.ts", "src/domain/review.ts", "src/domain/savings.ts", "src/domain/starter-rename-pairs.ts",
  ]);
});
