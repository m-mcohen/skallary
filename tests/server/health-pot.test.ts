// tests/server/health-pot.test.ts -- the HSA's routes: settings, account, limits, marks and ledger.
// A temp folder and a fresh app per test; invented accounts and rows, never the live database.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { NodeRepository } from "../../src/data/repo.node.js";
import type { Account, NormalizedTxn } from "../../src/domain/types.js";

let folder: string;
let repo: NodeRepository;
let server: Server;
let baseUrl: string;

const TODAY = "2026-06-30";
const CHARITY_MSG = "This account is the charity pot's account. An account can be one or the other.";

function account(id: string, name: string, extra: Partial<Account> = {}): Account {
  return { id, name, type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me", ...extra };
}
function row(id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null): NormalizedTxn {
  return { sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: null, isTransfer: false, sourceUpdatedAt: null };
}

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${baseUrl}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const get = async (path: string) => (await fetch(`${baseUrl}${path}`)).json();
const accounts = async (): Promise<Account[]> => get("/api/accounts");
const ledger = async (today = TODAY) => get(`/api/pots/hsa/ledger?today=${today}`);
const state = async () => get("/api/pots/hsa");
const pot = (extra: Record<string, unknown> = {}) => ({ on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"], ...extra });
const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;

beforeEach(async () => {
  vi.resetModules();
  folder = mkdtempSync(join(tmpdir(), "toy-health-pot-"));
  vi.stubEnv("LOCALAPPDATA", folder);
  repo = (await import("../../server/db/openDb.js")).openRepo();
  repo.upsertAccounts([
    account("chk", "Toy Checking"),
    account("card", "Toy Card", { type: "credit" }),
    account("A", "Toy Health A"),
    account("B", "Toy Health B"),
    account("give", "Toy Giving"),
  ]);
  repo.setAccountMaaserPot("give", true);
  repo.setSetting("charity_pot", JSON.stringify({ on: true, name: "Charity", kind: "percent", fixedCents: null, fixedFrom: null, counts: { me: true, partner: false, joint: false } }));
  repo.upsertTransactions([
    row("depA1", "A", "2026-01-15", 20000, null),
    row("depA2", "A", "2026-02-15", 25000, null),
    row("pbA", "A", "2026-03-10", -1500, null),
    row("pbChk", "chk", "2026-03-10", 1500, null),
    row("med1", "card", "2026-02-05", -6000, "Medical"),
    row("den1", "card", "2026-02-06", -2500, "Dental"),
    row("groc", "card", "2026-02-07", -4000, "Groceries"),
  ]);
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

const figures = (l: { depositsCents: number; medicalCents: number; paidBackCents: number; notYetPaidBackCents: number }) =>
  ({ depositsCents: l.depositsCents, medicalCents: l.medicalCents, paidBackCents: l.paidBackCents, notYetPaidBackCents: l.notYetPaidBackCents });

test("with no HSA saved, every account reads as before", async () => {
  const before = await accounts();
  expect(await state()).toEqual({ pot: null, accountId: null, accountProblem: null, earlierAccountIds: [], limits: [] });
  expect(await ledger()).toBeNull();
  expect(await accounts()).toEqual(before);
  expect(before.some((a) => a.healthPot)).toBe(false);
});

test("saving the HSA and its account flags that one account on read", async () => {
  expect((await send("PUT", "/api/pots/hsa", pot())).status).toBe(200);
  expect((await send("PUT", "/api/pots/hsa/account", { accountId: "A" })).status).toBe(200);
  const list = await accounts();
  expect(list.filter((a) => a.healthPot).map((a) => a.id)).toEqual(["A"]);
  expect(list.filter((a) => a.healthPotCurrent).map((a) => a.id)).toEqual(["A"]);
});

test("the HSA's account cannot also become the charity pot's or a savings destination", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  const before = await accounts();
  for (const res of [
    await send("POST", "/api/accounts/A/maaser-pot", { on: true }),
    await send("POST", "/api/accounts/A/savings-destination", { savingsDestination: "Investing" }),
  ]) {
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe("This account is the HSA's account. An account can be one or the other.");
  }
  expect(await accounts()).toEqual(before);
  // Any other account still can, and the switches can still be cleared on the HSA's own.
  expect((await send("POST", "/api/accounts/B/savings-destination", { savingsDestination: "Investing" })).status).toBe(204);
  expect((await send("POST", "/api/accounts/A/savings-destination", { savingsDestination: null })).status).toBe(204);
});

test("switching on and choosing the account is one save", async () => {
  const res = await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.pot.on).toBe(true);
  expect(body.accountId).toBe("A");
});

test("moving the HSA to another account keeps the first account's history", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  const first = await ledger();
  expect(figures(first)).toEqual({ depositsCents: 45000, medicalCents: 8500, paidBackCents: 1500, notYetPaidBackCents: 7000 });
  expect((await send("PUT", "/api/pots/hsa/account", { accountId: "B" })).status).toBe(200);
  const s = await state();
  expect(s.accountId).toBe("B");
  expect(s.earlierAccountIds).toEqual(["A"]);
  const list = await accounts();
  expect(list.filter((a) => a.healthPot).map((a) => a.id).sort()).toEqual(["A", "B"]);
  expect(list.filter((a) => a.healthPotCurrent).map((a) => a.id)).toEqual(["B"]);
  const second = await ledger();
  expect(figures(second)).toEqual(figures(first));
  expect(second.account.id).toBe("B");
});

test("an earlier account can be forgotten, the one in use cannot", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  await send("PUT", "/api/pots/hsa/account", { accountId: "B" });
  expect((await send("DELETE", "/api/pots/hsa/accounts/A")).status).toBe(200);
  expect((await state()).earlierAccountIds).toEqual([]);
  expect((await ledger()).depositsCents).toBe(0);
  const res = await send("DELETE", "/api/pots/hsa/accounts/B");
  expect(res.status).toBe(400);
  expect(await errorOf(res)).toBe("This is the HSA's account now. Choose another account first.");
  const unknown = await send("DELETE", "/api/pots/hsa/accounts/no-such-account");
  expect(unknown.status).toBe(400);
  expect(await errorOf(unknown)).toBe("Unknown account.");
});

test("a mark is refused on a row the HSA has no part in", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  const res = await send("PUT", "/api/pots/hsa/marks/groc", { kind: "not_hsa" });
  expect(res.status).toBe(400);
  expect(await errorOf(res)).toBe("This row has nothing to do with the HSA.");
  expect((await send("PUT", "/api/pots/hsa/marks/med1", { kind: "not_hsa" })).status).toBe(204);
});

test("changing the ticked categories changes what counts", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  const before = await ledger();
  expect((await send("PUT", "/api/pots/hsa", pot({ categories: ["Medical"] }))).status).toBe(200);
  const after = await ledger();
  expect(after.medicalCents).toBe(before.medicalCents - 2500);
  expect((await accounts()).find((a) => a.id === "A")!.healthPotCategories).toEqual(["Medical"]);
  expect((await send("PUT", "/api/pots/hsa/marks/den1", { kind: "not_hsa" })).status).toBe(400);
});

test("the HSA on with no account chosen counts nothing yet", async () => {
  expect((await send("PUT", "/api/pots/hsa", pot())).status).toBe(200);
  const l = await ledger();
  expect(l).not.toBeNull();
  expect(l.account).toBeNull();
  expect([l.depositsCents, l.medicalCents, l.paidBackCents, l.paidStraightCents]).toEqual([0, 0, 0, 0]);
  expect((await send("PUT", "/api/pots/hsa/marks/med1", { kind: "not_hsa" })).status).toBe(400);
  await send("PUT", "/api/pots/hsa/account", { accountId: "A" });
  expect((await ledger()).medicalCents).toBe(8500);
});

test("a mark can be set, read back and cleared", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  const before = (await ledger()).medicalCents;
  expect((await send("PUT", "/api/pots/hsa/marks/med1", { kind: "not_hsa" })).status).toBe(204);
  const marks = await get("/api/pots/hsa/marks");
  expect(marks.map((m: { sourceTransactionId: string; kind: string }) => [m.sourceTransactionId, m.kind])).toEqual([["med1", "not_hsa"]]);
  expect((await ledger()).medicalCents).toBe(before - 6000);
  expect((await send("DELETE", "/api/pots/hsa/marks/med1")).status).toBe(204);
  expect(await get("/api/pots/hsa/marks")).toEqual([]);
  expect((await ledger()).medicalCents).toBe(before);
});

describe("the charity pot's account cannot be the HSA's", () => {
  test("with the charity pot on", async () => {
    await send("PUT", "/api/pots/hsa", pot());
    const res = await send("PUT", "/api/pots/hsa/account", { accountId: "give" });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe(CHARITY_MSG);
    expect((await state()).accountId).toBeNull();
  });
  test("with the charity pot off: the account is still stored as the charity pot's", async () => {
    repo.setSetting("charity_pot", JSON.stringify({ on: false, name: "Charity", kind: "percent", fixedCents: null, fixedFrom: null, counts: { me: true, partner: false, joint: false } }));
    // The shown list has cleared the flag; the check reads the stored row.
    expect((await accounts()).find((a) => a.id === "give")!.maaserPot).toBeFalsy();
    const res = await send("PUT", "/api/pots/hsa", pot({ accountId: "give" }));
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe(CHARITY_MSG);
    expect(await state()).toEqual({ pot: null, accountId: null, accountProblem: null, earlierAccountIds: [], limits: [] });
  });
});

test("an account that later became a savings destination stops reading as the HSA", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  const off = { ...(await ledger()) };
  expect(off.depositsCents).toBe(45000);
  repo.connection().prepare("UPDATE accounts SET savings_destination=? WHERE id='A'").run("Emergency fund");
  expect((await accounts()).find((a) => a.id === "A")!.healthPot).toBeUndefined();
  expect((await state()).accountProblem).toBe("This account is a savings destination. Clear that under Settings, Accounts before making it the HSA.");
  expect((await ledger()).depositsCents).toBe(0);
});

test("switching the HSA off keeps its limits and marks, and switching on restores the ledger", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  await send("PUT", "/api/pots/hsa/limits/2026", { limitCents: 400000 });
  await send("PUT", "/api/pots/hsa/marks/med1", { kind: "not_hsa" });
  const on = await ledger();
  expect((await send("PUT", "/api/pots/hsa", pot({ on: false }))).status).toBe(200);
  expect(await ledger()).toBeNull();
  expect((await accounts()).some((a) => a.healthPot)).toBe(false);
  expect((await state()).limits).toEqual([{ year: 2026, limitCents: 400000, confirmed: true }]);
  expect((await get("/api/pots/hsa/marks")).length).toBe(1);
  await send("PUT", "/api/pots/hsa", pot());
  expect(await ledger()).toEqual(on);
});

test("a limit is saved confirmed and a new year carries it", async () => {
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  expect((await send("PUT", "/api/pots/hsa/limits/2025", { limitCents: 400000 })).status).toBe(200);
  expect((await state()).limits).toEqual([{ year: 2025, limitCents: 400000, confirmed: true }]);
  const l = await ledger("2026-02-01");
  expect(l.limitCarriedFrom).toBe(2025);
  expect(l.limitConfirmed).toBe(false);
});

test("a refused value writes nothing", async () => {
  const before = await state();
  const res = await send("PUT", "/api/pots/hsa", pot({ startMonth: "2026-13" }));
  expect(res.status).toBe(400);
  expect(await errorOf(res)).toBe("The start month reads like 2026-03.");
  expect(await state()).toEqual(before);
});

test("the giving category cannot be a medical category", async () => {
  const res = await send("PUT", "/api/pots/hsa", pot({ categories: ["Medical", "Charity"] }));
  expect(res.status).toBe(400);
  expect(await errorOf(res)).toBe("Charity is your giving category. It cannot also count as medical spending.");
  expect((await state()).pot).toBeNull();
});

test("the charity pot's routes answer as before", async () => {
  const before = { pot: await get("/api/settings/charity-pot"), marks: await get("/api/maaser-marks") };
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  await send("PUT", "/api/pots/hsa/limits/2026", { limitCents: 400000 });
  await send("PUT", "/api/pots/hsa/marks/med1", { kind: "not_hsa" });
  await send("PUT", "/api/pots/hsa/account", { accountId: "B" });
  await send("PUT", "/api/pots/hsa", pot({ on: false }));
  expect({ pot: await get("/api/settings/charity-pot"), marks: await get("/api/maaser-marks") }).toEqual(before);
});

test("a refused account leaves the switch and the account as they were", async () => {
  expect((await send("PUT", "/api/pots/hsa", pot({ on: false, accountId: "A" }))).status).toBe(200);
  const charity = await send("PUT", "/api/pots/hsa", pot({ accountId: "give" }));
  expect(charity.status).toBe(400);
  expect(await errorOf(charity)).toBe(CHARITY_MSG);
  let s = await state();
  expect(s.pot.on).toBe(false);
  expect(s.accountId).toBe("A");
  expect((await accounts()).some((a) => a.healthPot)).toBe(false);
  const unknown = await send("PUT", "/api/pots/hsa", pot({ accountId: "no-such-account" }));
  expect(unknown.status).toBe(400);
  expect(await errorOf(unknown)).toBe("Unknown account.");
  s = await state();
  expect(s.pot.on).toBe(false);
  expect(s.accountId).toBe("A");
});

test("the HSA changes no salary figure and no benefit", async () => {
  // Invented salary assumptions and one benefit, saved the way the Salary screen saves them.
  repo.setSetting("salary_benefits", JSON.stringify([{ name: "Toy health plan", amountCents: 12300, every: "month", beforeTax: true }]));
  const before = await get("/api/settings/salary");
  expect(JSON.stringify(before)).toContain("Toy health plan");
  await send("PUT", "/api/pots/hsa", pot({ accountId: "A" }));
  expect(await get("/api/settings/salary")).toEqual(before);
});

describe("the HSA's code does not read benefits or salary", () => {
  const IMPORT = /(?:from|import|require)\s*\(?\s*["'][^"']*\/(?:benefits|salary)(?:\.js)?["']/;
  test("the pattern catches each import form", () => {
    expect(IMPORT.test('import { x } from "../../src/domain/benefits.js";')).toBe(true);
    expect(IMPORT.test('import "../../src/domain/benefits.js";')).toBe(true);
    expect(IMPORT.test('await import("../../src/domain/salary.js")')).toBe(true);
    expect(IMPORT.test('import { x } from "./salarySettings.js";')).toBe(false);
  });
  test("none of the HSA's files imports them", () => {
    const root = join(__dirname, "../..");
    for (const f of [
      "src/domain/pots/health-pot.ts", "src/domain/pots/health-role.ts", "src/data/health-input.node.ts",
      "server/services/potService.ts", "server/services/healthAccounts.ts",
    ]) {
      const text = readFileSync(join(root, f), "utf8");
      expect(IMPORT.test(text), f).toBe(false);
      expect(text.includes("salarySettingsService"), f).toBe(false);
    }
  });
});
