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

  // The walk-through: the net worth chart's last point said Dec 31 on Dec 9. The month in progress is read today.
  it("dates each month's balance at its last day, and this month's at the day the sample runs through", async () => {
    const { repo, loadSampleBank } = await fresh();
    loadSampleBank(repo, buildDemo({ endMonth: "2026-12", through: "2026-12-09" }));
    const days = [...new Set(repo.listBalanceReadings().map((r) => r.recordedOn))].sort();
    expect(days.at(-1)).toBe("2026-12-09");
    expect(days.at(-2)).toBe("2026-11-30");
    for (const a of repo.getAccountBalances()) expect(a.asOf, a.accountId).toBe("2026-12-09");
  });

  // The walk-through: the Dashboard's "Fixed costs (budget)" read $0.00, because no sample line was marked as a
  // fixed bill (Set up budget, unlike the old seed, never marks one). The sample marks its own, as a household would.
  it("marks the sample's fixed bills as fixed, and leaves a line the household already set alone", async () => {
    const { repo, loadSampleBank } = await fresh();
    repo.upsertCategorySetting({ planningCategory: "Phone", recurring: false, recurringSource: "user", pinned: false });
    loadSampleBank(repo, demo);
    const fixed = repo.getCategorySettings().filter((s) => s.recurring === true).map((s) => s.planningCategory).sort();
    expect(fixed).toEqual(["Auto Insurance", "Child Care", "Internet & Cable", "Memberships", "Rent", "Renter's Insurance"]);
    expect(repo.getCategorySettings().find((s) => s.planningCategory === "Phone")).toMatchObject({ recurring: false, recurringSource: "user" });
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

  it("four of the ten get a suggestion by the review rule, and six get none", async () => {
    const { queue, repo } = await queueOf(demo, { learn: true });
    const { prepareTransactions } = await import("../../src/domain/pipeline.js");
    const { ruleKeyFor } = await import("../../src/domain/rules.js");
    const { readHealthInput } = await import("../../src/data/health-input.node.js");
    const mapping = repo.getCategoryMappings();
    // The rule `skl review` uses (lane 4, src/domain/review.ts likelyCategory), written out the same way: the
    // history is the prepared rows (rules and corrections applied); a row's key is the one `skl file --all`
    // uses (ruleKeyFor); every earlier filed, non-transfer row with that key must sit in one category.
    const history = prepareTransactions(repo.getTransactions(), { rules: repo.getCategorizationRules(), adjustments: repo.getTransactionAdjustments(), accounts: repo.getAccounts(), mapping, health: readHealthInput(repo) });
    const likely = (t: (typeof queue)[number]): string | null => {
      const key = ruleKeyFor(t);
      if (!key) return null;
      const seen = new Set<string>();
      for (const h of history) {
        if (h.sourceTransactionId === t.sourceTransactionId || !h.sourceCategory || h.isTransfer) continue;
        if (ruleKeyFor(h) !== key) continue;
        seen.add(mapping[h.sourceCategory] ?? h.sourceCategory);
      }
      return seen.size === 1 ? [...seen][0] : null;
    };
    const byId = new Map(queue.map((t) => [t.sourceTransactionId, t]));
    const found = demoReviewRows().map((r) => [r.id, likely(byId.get(r.id)!)] as const);
    expect(found).toEqual(demoReviewRows().map((r) => [r.id, r.historyCategory]));
    expect(found.filter(([, c]) => c !== null).map(([id]) => id)).toEqual(["demo-review-05", "demo-review-06", "demo-review-07", "demo-review-08"]);
    expect(found.filter(([, c]) => c === null)).toHaveLength(6);
    // Each suggestion rests on exactly one earlier visit, so the app has no rule to learn from it (it needs two).
    for (const r of demoReviewRows().filter((r) => r.historyCategory)) {
      const visits = history.filter((h) => h.sourceTransactionId !== r.id && h.sourceCategory && ruleKeyFor(h) === r.merchant.toLowerCase());
      expect(visits.map((h) => h.sourceTransactionId), r.merchant).toEqual([r.earlier!.id]);
    }
  });
});
