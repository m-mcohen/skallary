// tests/server/health-input.test.ts
//
// Every server path that works out figures reads the same HSA input, from the stored rows. The pot
// and its accounts are written with the store directly (the routes come later). A temp folder per
// test; invented accounts and rows.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { NodeRepository } from "../../src/data/repo.node.js";
import type { Account, NormalizedTxn } from "../../src/domain/types.js";

let folder: string;
let repo: NodeRepository;

function account(id: string, extra: Partial<Account> = {}): Account {
  return { id, name: `Toy ${id}`, type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me", ...extra };
}
function row(id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null): NormalizedTxn {
  return { sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null };
}

beforeEach(async () => {
  vi.resetModules();
  folder = mkdtempSync(join(tmpdir(), "toy-health-input-"));
  vi.stubEnv("LOCALAPPDATA", folder);
  repo = (await import("../../server/db/openDb.js")).openRepo();
});
afterEach(() => {
  repo?.connection().close();
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

async function storeHsa(accountId: string, on = true) {
  const { potsStore } = await import("../../src/data/pots.store.js");
  potsStore(repo.connection()).savePotWithCurrentAccount(
    { id: "hsa", kind: "health", name: "HSA", on, startMonth: "2026-01", settings: { categories: ["Medical", "Dental"] } }, accountId, "2026-01-01T00:00:00Z");
}
const services = async () => ({
  health: await import("../../server/services/healthAccounts.js"),
  seed: await import("../../server/services/seedBudgetService.js"),
  snapshot: await import("../../server/services/snapshotService.js"),
  connector: await import("../../server/services/connectorService.js"),
  read: await import("../../server/services/readService.js"),
  settings: await import("../../server/services/settingsService.js"),
  spending: await import("../../server/services/spendingService.js"),
  domain: await import("../../src/domain/pots/health-pot.js"),
});
const roleOf = (rows: NormalizedTxn[], id: string) => rows.find((t) => t.sourceTransactionId === id)?.healthRole;

test("with nothing stored the input is the no-HSA value", async () => {
  repo.upsertAccounts([account("a"), account("chk")]);
  repo.upsertTransactions([row("d", "a", "2026-02-01", 15000, "Paychecks"), row("g", "chk", "2026-02-02", -4000, "Groceries")]);
  const s = await services();
  const before = s.seed.preparedInputs();
  expect(s.health.healthInputOnRead()).toBe(s.domain.NO_HEALTH_POT);
  await storeHsa("a", false);
  expect(s.health.healthInputOnRead()).toBe(s.domain.NO_HEALTH_POT);
  expect(s.seed.preparedInputs()).toEqual(before);
});

test("an HSA account that is also stored as the charity pot's, with the charity pot off", async () => {
  repo.upsertAccounts([account("b"), account("chk")]);
  repo.setAccountMaaserPot("b", true);
  repo.upsertTransactions([row("dep", "b", "2026-02-01", 15000, null)]);
  const s = await services();
  const before = { prepared: s.seed.preparedInputs(), snapshot: s.snapshot.snapshotPrepared().prepared, queue: s.connector.getUncategorized() };
  await storeHsa("b");
  expect(s.health.healthInputOnRead().accountIds.size).toBe(0);
  expect(s.read.getAccounts().find((a) => a.id === "b")!.healthPot).toBeUndefined();
  expect(s.seed.preparedInputs()).toEqual(before.prepared);
  expect(s.snapshot.snapshotPrepared().prepared).toEqual(before.snapshot);
  expect(s.connector.getUncategorized()).toEqual(before.queue);
});

test("every server path reads the same input", async () => {
  repo.upsertAccounts([account("a"), account("chk")]);
  repo.upsertTransactions([row("dep", "a", "2026-02-01", 15000, "Paychecks"), row("g", "chk", "2026-02-02", -4000, "Groceries")]);
  const s = await services();
  const now = () => new Date(2026, 5, 30, 12);
  const spentOff = s.spending.spendingReport({ year: "2026" }, now).totals;
  await storeHsa("a");
  expect(roleOf(s.seed.preparedInputs().prepared, "dep")).toBe("deposit");
  expect(roleOf(s.snapshot.snapshotPrepared().prepared, "dep")).toBe("deposit");
  expect(s.spending.spendingReport({ year: "2026" }, now).totals).toEqual(spentOff);

  // A deposit with no category and no other leg: in the review queue with the HSA off, out of it
  // with the HSA on. Its flags say nothing, so only the role takes it out.
  repo.upsertTransactions([row("dep2", "a", "2026-03-01", 9000, null)]);
  expect(s.connector.getUncategorized().map((t) => t.sourceTransactionId)).not.toContain("dep2");
  await storeHsa("a", false);
  expect(s.connector.getUncategorized().map((t) => t.sourceTransactionId)).toContain("dep2");
});

test("the snapshot path reads the HSA's interest with the stored mapping", async () => {
  repo.upsertAccounts([account("a"), account("chk")]);
  repo.setCategoryMapping("Bank Credit", "Interest");
  repo.upsertTransactions([row("int", "a", "2026-03-31", 130, "Bank Credit")]);
  const s = await services();
  await storeHsa("a");
  // The snapshot passes the saving rule no mapping; the HSA input carries its own.
  expect(roleOf(s.snapshot.snapshotPrepared().prepared, "int")).toBe("earnings");
  expect(roleOf(s.seed.preparedInputs().prepared, "int")).toBe("earnings");
});

test("these paths keep their charity pot reading", async () => {
  repo.upsertAccounts([account("a"), account("g"), account("chk")]);
  repo.setAccountMaaserPot("g", true);
  // A payment from the giving account lands under Charity only while the stored flag is read.
  repo.upsertTransactions([row("gift", "g", "2026-02-03", -2000, "Groceries")]);
  const s = await services();
  const charity = () => s.seed.preparedInputs().rollups.filter((r) => r.planningCategory === "Charity").reduce((n, r) => n + r.amountCents, 0);
  const snapshotFlag = () => s.snapshot.snapshotPrepared().accounts.find((x) => x.id === "g")!.maaserPot;
  expect(charity()).toBe(2000);
  expect(snapshotFlag()).toBe(true);
  await storeHsa("a");
  expect(charity()).toBe(2000);
  expect(snapshotFlag()).toBe(true);
});

test("with the charity pot off, a payment from the giving account is not the HSA's on any server path", async () => {
  repo.upsertAccounts([account("a"), account("g"), account("chk")]);
  repo.setAccountMaaserPot("g", true);
  repo.upsertTransactions([row("med", "g", "2026-02-03", -3000, "Medical")]);
  const s = await services();
  const rollupsBefore = s.seed.preparedInputs().rollups;
  await storeHsa("a");
  expect(roleOf(s.seed.preparedInputs().prepared, "med")).toBeUndefined();
  expect(roleOf(s.snapshot.snapshotPrepared().prepared, "med")).toBeUndefined();
  expect(s.seed.preparedInputs().rollups).toEqual(rollupsBefore);
  expect(rollupsBefore).toContainEqual(expect.objectContaining({ planningCategory: "Charity", amountCents: 3000 }));
  const shown = s.read.getAccounts();
  expect(shown.find((x) => x.id === "g")).toMatchObject({ maaserPot: false, healthPotCharityAccount: true });
  expect(s.domain.healthInputOf(shown, {}).charityAccountIds).toEqual(new Set(["g"]));
});

test("the partner's medical row is not the HSA's while partner accounts are left out", async () => {
  repo.upsertAccounts([account("a"), account("pc")]);
  // Saving accounts keeps each one's stored owner, so the owner is set the way the app sets it.
  repo.setAccountOwner("pc", "partner");
  repo.upsertTransactions([row("pmed", "pc", "2026-02-03", -3000, "Medical")]);
  repo.setSetting("include_partner_accounts", "false");
  const s = await services();
  await storeHsa("a");
  expect(roleOf(s.seed.preparedInputs().prepared, "pmed")).toBeUndefined();
  repo.setSetting("include_partner_accounts", "true");
  expect(roleOf(s.seed.preparedInputs().prepared, "pmed")).toBe("medical");
});

test("accounts are stamped from the stored rows", async () => {
  repo.upsertAccounts([account("a"), account("chk")]);
  const s = await services();
  await storeHsa("a");
  // The charity pot on, so withPotAccount hands the altered list through as it is: with it off,
  // the added flag would be cleared before the stamps are worked out.
  repo.setSetting("charity_pot", JSON.stringify({ on: true, name: "Giving", kind: "percent", fixedCents: null, fixedFrom: null, counts: { me: true, partner: false, joint: false } }));
  const altered = repo.getAccounts().map((x) => (x.id === "a" ? { ...x, maaserPot: true } : x));
  expect(s.settings.withPotAccount(altered).find((x) => x.id === "a")).toMatchObject({ healthPot: true, healthPotCurrent: true, healthPotCategories: ["Medical", "Dental"] });
  repo.setAccountSavingsDestination("a", "Investing");
  const stamped = s.settings.withPotAccount(repo.getAccounts());
  expect(stamped.some((x) => x.healthPot || x.healthPotCurrent || x.healthPotCategories)).toBe(false);
});
