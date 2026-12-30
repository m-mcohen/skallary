// tests/server/health-pot-paths.test.ts -- every server path that works out figures reads the HSA
// the same way, now switched on through the routes (Task 7B's checks, end to end). A temp folder
// and a fresh app per test; invented accounts and rows.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { NodeRepository } from "../../src/data/repo.node.js";
import type { Account, NormalizedTxn } from "../../src/domain/types.js";

let folder: string;
let repo: NodeRepository;
let server: Server;
let baseUrl: string;

function account(id: string, name: string): Account {
  return { id, name, type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" };
}
function row(id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null): NormalizedTxn {
  return { sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null };
}
const send = (method: string, path: string, body?: unknown) =>
  fetch(`${baseUrl}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const get = async (path: string) => (await fetch(`${baseUrl}${path}`)).json();
const switchOn = () => send("PUT", "/api/pots/hsa", { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"], accountId: "hsa" });

beforeEach(async () => {
  vi.resetModules();
  folder = mkdtempSync(join(tmpdir(), "toy-health-paths-"));
  vi.stubEnv("LOCALAPPDATA", folder);
  repo = (await import("../../server/db/openDb.js")).openRepo();
  repo.upsertAccounts([account("chk", "Toy Checking"), account("hsa", "Toy Health"), account("give", "Toy Giving")]);
  // The giving account carries the stored charity flag, with the charity pot off.
  repo.setAccountMaaserPot("give", true);
  repo.setSetting("charity_pot", JSON.stringify({ on: false, name: "Charity", kind: "percent", fixedCents: null, fixedFrom: null, counts: { me: true, partner: false, joint: false } }));
  // One deposit filed under Paychecks in a complete past month, with no other leg.
  repo.upsertTransactions([row("dep", "hsa", "2026-03-12", 15000, "Paychecks"), row("groc", "chk", "2026-03-14", -4000, "Groceries")]);
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>((resolve) => {
    server = buildApp().listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  repo?.connection().close();
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

const services = async () => ({
  seed: await import("../../server/services/seedBudgetService.js"),
  snapshot: await import("../../server/services/snapshotService.js"),
  trailing: await import("../../server/services/trailingService.js"),
});
const sumOf = (rollups: { period: string; kind: string; amountCents: number }[], month: string, kind: string) =>
  rollups.filter((r) => r.period === month && r.kind === kind).reduce((n, r) => n + r.amountCents, 0);

test("budget suggestions read the HSA", async () => {
  const s = await services();
  const off = s.seed.preparedInputs().rollups;
  expect(sumOf(off, "2026-03", "income")).toBe(15000);
  expect((await switchOn()).status).toBe(200);
  const on = s.seed.preparedInputs().rollups;
  expect(sumOf(on, "2026-03", "income")).toBe(sumOf(off, "2026-03", "income") - 15000);
  expect(sumOf(on, "2026-03", "saving")).toBe(sumOf(off, "2026-03", "saving"));
});

test("trailing spend follows", async () => {
  const s = await services();
  const now = () => new Date(2026, 5, 15, 12);
  const before = s.trailing.trailingSpend(12, now);
  await switchOn();
  expect(s.trailing.trailingSpend(12, now)).toEqual(before);
});

test("a saved snapshot is worked out with the HSA", async () => {
  const s = await services();
  const roleOff = s.snapshot.snapshotPrepared().prepared.find((t) => t.sourceTransactionId === "dep")!.healthRole;
  expect(roleOff).toBeUndefined();
  await switchOn();
  expect(s.snapshot.snapshotPrepared().prepared.find((t) => t.sourceTransactionId === "dep")!.healthRole).toBe("deposit");
});

test("these paths keep their charity pot reading", async () => {
  const s = await services();
  const flag = () => s.snapshot.snapshotPrepared().accounts.find((a) => a.id === "give")!.maaserPot;
  expect(flag()).toBe(true);
  await switchOn();
  expect(flag()).toBe(true);
});

test("with no HSA stored these paths answer as before", async () => {
  const s = await services();
  const before = s.seed.preparedInputs();
  expect(await get("/api/pots/hsa")).toMatchObject({ pot: null });
  expect(await get("/api/pots/hsa/ledger")).toBeNull();
  expect(s.seed.preparedInputs()).toEqual(before);
});

test("a payment from the giving account is never the HSA's, charity pot off", async () => {
  repo.upsertTransactions([row("gmed", "give", "2026-04-03", -3000, "Medical")]);
  const s = await services();
  const rollupsOff = s.seed.preparedInputs().rollups.filter((r) => r.period === "2026-04");
  expect(rollupsOff.length).toBeGreaterThan(0);
  await switchOn();
  const ledger = await get("/api/pots/hsa/ledger?today=2026-06-30");
  expect(ledger.medicalCents).toBe(0);
  const shown = ((await get("/api/accounts")) as Account[]).find((a) => a.id === "give")!;
  expect(shown.healthPotCharityAccount).toBe(true);
  expect(shown.maaserPot).toBeFalsy();
  expect(s.seed.preparedInputs().rollups.filter((r) => r.period === "2026-04")).toEqual(rollupsOff);
});
