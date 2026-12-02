import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDemo } from "../../demo/household.js";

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
    // The pot flag and a mapping for every source category come through.
    expect(repo.getAccounts().filter((a) => a.maaserPot).map((a) => a.id)).toEqual([demo.pot.accountId]);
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
