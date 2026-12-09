import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_IDS, buildDemo } from "../../demo/household.js";
import { demoReviewRows } from "../demo.js";

// Each test opens its own made-up database in the temp folder (the pattern in
// tests/server/sample-instance.test.ts). The modules are loaded afresh so each test gets its own.
const savedLocal = process.env.LOCALAPPDATA;
const demo = buildDemo({ endMonth: "2026-10", through: "2026-10-31" });

async function fresh() {
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "sample-bank-"));
  const { openRepo } = await import("../../server/db/openDb.js");
  const { loadSampleBank, SampleBankAlreadyLoaded } = await import("../../demo/sample-bank.js");
  return { repo: openRepo(), loadSampleBank, SampleBankAlreadyLoaded };
}

beforeEach(() => vi.restoreAllMocks());
afterEach(() => { process.env.LOCALAPPDATA = savedLocal; });

describe("loading the sample bank", () => {
  it("loads every account, transaction and month-end balance", async () => {
    const { repo, loadSampleBank } = await fresh();
    const out = loadSampleBank(repo, demo);
    expect(out).toEqual({ accounts: demo.accounts.length, transactions: demo.transactions.length });
    expect(repo.getAccounts()).toHaveLength(demo.accounts.length);
    expect(repo.getTransactions()).toHaveLength(demo.transactions.length);
    const months = new Set(demo.transactions.map((t) => t.date.slice(0, 7))).size;
    expect(repo.listBalanceReadings()).toHaveLength(demo.accounts.length * months);
    // The default sample has no charity pot account; a mapping for every source category comes through.
    expect(repo.getAccounts().filter((a) => a.maaserPot)).toEqual([]);
    const mapped = repo.getCategoryMappings();
    for (const t of demo.transactions) expect(mapped[t.sourceCategory ?? "Uncategorized"]).toBeDefined();
  });

  it("refuses a second load and changes nothing", async () => {
    const { repo, loadSampleBank, SampleBankAlreadyLoaded } = await fresh();
    loadSampleBank(repo, demo);
    const counts = () => [repo.getAccounts().length, repo.getTransactions().length, repo.listBalanceReadings().length];
    const before = counts();
    expect(() => loadSampleBank(repo, demo)).toThrow(SampleBankAlreadyLoaded);
    expect(counts()).toEqual(before);
  });

  it("a failure part-way leaves nothing behind", async () => {
    const { repo, loadSampleBank } = await fresh();
    vi.spyOn(repo, "upsertAccountBalances").mockImplementation(() => { throw new Error("disk full"); });
    expect(() => loadSampleBank(repo, demo)).toThrow("disk full");
    expect(repo.getAccounts()).toHaveLength(0);
    expect(repo.getTransactions()).toHaveLength(0);
  });
});

describe("the sample without a charity account", () => {
  it("loads six accounts, none flagged as a charity pot, and gifts from checking and a card", async () => {
    const { repo, loadSampleBank } = await fresh();
    loadSampleBank(repo, demo);
    const ids = new Set(repo.getAccounts().map((a) => a.id));
    expect(ids.size).toBe(6);
    expect(repo.getAccounts().some((a) => a.maaserPot)).toBe(false);
    const rows = repo.getTransactions();
    expect(rows.every((t) => ids.has(t.accountId))).toBe(true);
    expect(new Set(rows.filter((t) => t.sourceCategory === "Charity").map((t) => t.accountId))).toEqual(new Set([ACCOUNT_IDS.checking, ACCOUNT_IDS.alexCard]));
    // Names the starter rules and groups now use are the names the sample files under.
    const mapped = repo.getCategoryMappings();
    expect(mapped.Gasoline).toBe("Gasoline");
    expect(mapped.Utilities).toBe("Utilities");
    expect(mapped.Gas).toBeUndefined();
    expect(mapped["Gas & Electric"]).toBeUndefined();
  });
});

describe("the review queue the app builds from the sample", () => {
  /** The app's own pipeline: the rows, the household's rules and adjustments, the accounts and the mappings. */
  async function queueOf(d: typeof demo, { learn }: { learn: boolean }) {
    const { repo, loadSampleBank } = await fresh();
    loadSampleBank(repo, d);
    const starter = await import("../../server/services/starterService.js");
    starter.applyStarterFiling("standard-rules");
    const connector = await import("../../server/services/connectorService.js");
    if (learn) connector.bootstrapRules();
    return { queue: connector.getUncategorized(), repo };
  }
  const wanted = () => demoReviewRows().map((r) => r.id).sort();

  it("holds exactly ten rows after the starter rules: eight in the latest month, two older", async () => {
    const { queue } = await queueOf(demo, { learn: false });
    expect(queue.map((t) => t.sourceTransactionId).sort()).toEqual(wanted());
    expect(queue).toHaveLength(10);
    expect(queue.filter((t) => t.date.startsWith("2026-10"))).toHaveLength(8);
    expect(queue.filter((t) => !t.date.startsWith("2026-10"))).toHaveLength(2);
    expect(queue.every((t) => !t.sourceCategory && !t.isTransfer)).toBe(true);
  });

  it("still holds those ten after the app learns rules from the sample's history", async () => {
    const { queue } = await queueOf(demo, { learn: true });
    expect(queue.map((t) => t.sourceTransactionId).sort()).toEqual(wanted());
  });

  it("still holds eight in the latest month for a sample built on the 2nd", async () => {
    const early = buildDemo({ endMonth: "2026-12", through: "2026-12-02" });
    const { queue } = await queueOf(early, { learn: false });
    expect(queue).toHaveLength(10);
    expect(queue.filter((t) => t.date.startsWith("2026-12"))).toHaveLength(8);
  });

  it("four of the ten point at one category through the history, and six point at none", async () => {
    const { queue, repo } = await queueOf(demo, { learn: false });
    // The history's own categories, by the shop's first word. A word that two categories share is no suggestion.
    const firstWord = (name: string) => name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0];
    const history = repo.getTransactions().filter((t) => t.sourceCategory && !t.isTransfer && t.merchant);
    const suggestion = (merchant: string): string | null => {
      const categories = new Set(history.filter((h) => firstWord(h.merchant!) === firstWord(merchant)).map((h) => h.sourceCategory!));
      return categories.size === 1 ? [...categories][0] : null;
    };
    const byId = new Map(queue.map((t) => [t.sourceTransactionId, t]));
    const found = demoReviewRows().map((r) => [r.id, suggestion(byId.get(r.id)!.merchant!)] as const);
    expect(found).toEqual(demoReviewRows().map((r) => [r.id, r.historyCategory]));
    expect(found.filter(([, c]) => c !== null)).toHaveLength(4);
    expect(found.filter(([, c]) => c === null)).toHaveLength(6);
    // The four are new spellings: the shop's whole earlier name is not inside them, so no rule files them by itself.
    for (const r of demoReviewRows().filter((r) => r.historyCategory)) {
      const earlier = history.filter((h) => firstWord(h.merchant!) === firstWord(r.merchant)).map((h) => h.merchant!.toLowerCase());
      expect(earlier.some((e) => r.merchant.toLowerCase().includes(e)), r.merchant).toBe(false);
    }
  });
});
