// tests/domain/pots/health-pass.test.ts
//
// The HSA pass runs last inside both prepare functions, with the facts they build, and no caller
// can leave it out. Invented accounts and rows.
import { expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { prepareForRollup, prepareTransactions } from "../../../src/domain/pipeline";
import { classify } from "../../../src/domain/dedup";
import { rollupMonthly } from "../../../src/domain/rollups";
import { detectRecurring } from "../../../src/domain/recurring";
import { NO_HEALTH_POT, healthInputFrom, healthLedger, type HealthInput } from "../../../src/domain/pots/health-pot";
import type { Account, NormalizedTxn } from "../../../src/domain/types";
import type { TransactionAdjustment } from "../../../src/domain/adjustments";
import type { CategorizationRule } from "../../../src/domain/rules";

function account(id: string): Account {
  return { id, name: `Toy ${id}`, type: null, institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" };
}
const accounts = [account("hsa"), account("chk"), account("card")];
const pot = { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"] };
const health = healthInputFrom(accounts, pot, [{ accountId: "hsa", current: true }], {});
const today = "2026-06-30";

function row(id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null, extra: Partial<NormalizedTxn> = {}): NormalizedTxn {
  return { sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null, ...extra };
}
const recategorize = (id: string, toCategory: string): TransactionAdjustment => ({ matchKind: "id", sourceTransactionId: id, action: "recategorize", toCategory });
const markTransfer = (id: string): TransactionAdjustment => ({ matchKind: "id", sourceTransactionId: id, action: "transfer" });
const byId = (rows: NormalizedTxn[], id: string) => rows.find((t) => t.sourceTransactionId === id)!;

test("a caller that leaves the HSA out is stopped", () => {
  const rows = [row("a", "chk", "2026-01-02", -100, null)];
  expect(() => prepareTransactions(rows, { rules: [], adjustments: [] } as never))
    .toThrow("prepareTransactions needs the HSA input: pass what healthInput gives, or NO_HEALTH_POT in a test.");
  expect(() => prepareForRollup(rows, [], [], {}, undefined as never))
    .toThrow("prepareForRollup needs the HSA input: pass what healthInput gives, or NO_HEALTH_POT in a test.");
});

test("the pass sees the row as corrected", () => {
  const rows = [row("in", "hsa", "2026-02-01", 15000, null), row("out", "chk", "2026-02-01", -15000, null)];
  const prepared = prepareTransactions(rows, { rules: [], adjustments: [recategorize("out", "Investing")], accounts, mapping: {}, health });
  expect(byId(prepared, "out").healthRole).toBe("depositLeg");
  expect(byId(prepared, "in").healthRole).toBe("deposit");
  expect(classify(byId(prepared, "out"), {}).kind).toBe("transfer");
  expect(classify(byId(prepared, "in"), {}).kind).toBe("transfer");
});

test("a row a person marked as a transfer is a payback", () => {
  const prepared = prepareTransactions([row("p", "hsa", "2026-03-01", -1500, "Medical")], { rules: [], adjustments: [markTransfer("p")], accounts, mapping: {}, health });
  expect(prepared[0].healthRole).toBe("payback");
});

test("a corrected payback is still a payback", () => {
  const rows = [row("p", "hsa", "2026-03-01", -1500, null), row("leg", "chk", "2026-03-01", 1500, null)];
  const prepared = prepareTransactions(rows, { rules: [], adjustments: [recategorize("p", "Medical")], accounts, mapping: {}, health });
  expect(byId(prepared, "p").healthRole).toBe("payback");
  expect(byId(prepared, "leg").healthRole).toBe("paybackLeg");
  expect(classify(byId(prepared, "p"), {}).kind).toBe("transfer");
  expect(classify(byId(prepared, "leg"), {}).kind).toBe("transfer");
  expect(healthLedger({ prepared, accounts, pot, limits: [], marks: [], today })!.paidBackCents).toBe(1500);
});

test("money going into the HSA is not a repeating charge", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];
  const rows = months.flatMap((m, i) => [
    row(`out-${i}`, "chk", `${m}-03`, -7500, null, { payee: "Toy HSA Bank" }),
    row(`in-${i}`, "hsa", `${m}-03`, 7500, null, { payee: "Toy HSA Bank" }),
  ]);
  const rules: CategorizationRule[] = [{ id: 1, priority: 1, accountId: "chk", amountCents: -7500, action: "categorize", toCategory: "Investing" }];
  // Exactly as the Recurring screen calls it: no accounts for the saving rule.
  const asRecurring = (h: HealthInput, adjustments: TransactionAdjustment[] = []) => prepareTransactions(rows, { rules, adjustments, mapping: {}, health: h });
  expect(detectRecurring(asRecurring(health), {}, today, [])).toEqual([]);
  expect(detectRecurring(asRecurring(NO_HEALTH_POT), {}, today, []).length).toBe(1);
  const insurance = months.map((_, i) => recategorize(`out-${i}`, "Insurance"));
  expect(detectRecurring(asRecurring(health, insurance), {}, today, [])).toEqual([]);
});

test("the snapshot path reads interest as the screens do", () => {
  const h: HealthInput = { accountIds: new Set(["hsa"]), mapping: { "Bank Credit": "Interest" }, medicalCategories: ["Medical", "Dental"], charityAccountIds: new Set(), uncountedAccountIds: new Set() };
  const prepared = prepareTransactions([row("i", "hsa", "2026-03-31", 130, "Bank Credit")], { rules: [], adjustments: [], accounts, health: h });
  expect(prepared[0].healthRole).toBe("earnings");
});

test("a snapshot and a screen read the HSA's interest the same", () => {
  const h: HealthInput = { accountIds: new Set(["hsa"]), mapping: { "Bank Credit": "Interest" }, medicalCategories: ["Medical", "Dental"], charityAccountIds: new Set(), uncountedAccountIds: new Set() };
  const twoAccounts = [account("hsa"), account("chk")];
  const rows = [row("in", "hsa", "2026-03-31", 130, "Bank Credit"), row("out", "hsa", "2026-03-31", -130, null)];
  const ways = {
    screen: prepareTransactions(rows, { rules: [], adjustments: [], accounts: twoAccounts, mapping: h.mapping, health: h }),
    snapshot: prepareTransactions(rows, { rules: [], adjustments: [], accounts: twoAccounts, health: h }),
    tieout: prepareTransactions(rows, { rules: [], adjustments: [], health: h }),
  };
  for (const prepared of Object.values(ways)) {
    expect(byId(prepared, "in").healthRole).toBe("earnings");
    expect(classify(byId(prepared, "in"), h.mapping).kind).toBe("investment_income");
    expect(byId(prepared, "out").healthRole).toBe("washed");
    expect(classify(byId(prepared, "out"), h.mapping).kind).toBe("transfer");
    expect(rollupMonthly(prepared, twoAccounts, h.mapping)).toEqual([{ period: "2026-03", planningCategory: "Interest", kind: "investment_income", amountCents: 130 }]);
  }
  // What this guards against: without the mapping the caller's own pass washes both rows.
  expect(byId(ways.snapshot, "in").isWash).toBe(true);
  expect(byId(ways.tieout, "in").isWash).toBe(true);
  const withoutHsa = prepareTransactions(rows, { rules: [], adjustments: [], accounts: twoAccounts, health: NO_HEALTH_POT });
  expect(rollupMonthly(withoutHsa, twoAccounts, h.mapping)).toEqual([]);
});

test("a person's correction un-washes an HSA row", () => {
  const rows = [row("in", "hsa", "2026-04-01", 500, null), row("out", "hsa", "2026-04-01", -500, null)];
  const prepared = prepareTransactions(rows, { rules: [], adjustments: [recategorize("out", "Medical")], accounts, mapping: {}, health });
  expect(byId(prepared, "out").healthRole).toBe("paidStraight");
  expect(classify(byId(prepared, "out"), {})).toEqual({ kind: "expense", planningCategory: "Medical" });
  expect(byId(prepared, "in").healthRole).toBe("washed");
  const marked = prepareTransactions(rows, { rules: [], adjustments: [markTransfer("out")], accounts, mapping: {}, health });
  expect(byId(marked, "out").healthRole).toBe("washed");
  expect(byId(marked, "in").healthRole).toBe("washed");
});

const ROOT = join(__dirname, "../../..");
function sourceFiles(tops: string[]): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) files.push(relative(ROOT, path).replace(/\\/g, "/"));
    }
  };
  for (const top of tops) walk(join(ROOT, top));
  return files;
}
const codeLines = (file: string) => readFileSync(join(ROOT, file), "utf8").split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*)/.test(l));

test("no production caller opts out", () => {
  const offenders = sourceFiles(["src/ui", "server", "cli", "scripts", "demo"]).filter((f) => /\bNO_HEALTH_POT\b/.test(readFileSync(join(ROOT, f), "utf8")));
  expect(offenders).toEqual([]);
  // health-pot.ts defines it; pipeline.ts names it only in the field's comment and in the message
  // that tells a test what to pass.
  const inDomain = sourceFiles(["src"]).filter((f) => /\bNO_HEALTH_POT\b/.test(readFileSync(join(ROOT, f), "utf8")));
  expect(inDomain).toEqual(["src/domain/pipeline.ts", "src/domain/pots/health-pot.ts"]);
});

// A row is prepared by prepareTransactions or prepareForRollup and nothing else, or the HSA is skipped.
test("no figure path prepares rows by hand", () => {
  const files = sourceFiles(["src", "server", "cli", "scripts", "demo"]);
  const callers = (text: string) => files.filter((f) => codeLines(f).some((l) => l.includes(text)));
  expect(callers("applyAdjustments(")).toEqual(["src/domain/adjustments.ts", "src/domain/pipeline.ts"]);
  expect(callers("classifySavings(")).toEqual(["src/domain/pipeline.ts", "src/domain/savings.ts"]);
});
