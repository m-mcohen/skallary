// tests/server/expected-charges.test.ts -- the expected-charge service makes the screen's checks again: a
// budget line the household has (a spending one, not Charity), an account the app knows, and a first payment
// today or later (an edit may keep one that has passed). Invented names only.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { NodeRepository } from "../../src/data/repo.node.js";

let folder: string;
let repo: NodeRepository;
let service: typeof import("../../server/services/expectedChargesService.js").expectedChargesService;
const clock = { now: new Date(2026, 11, 11, 12) };
const GYM = { label: "Northgate Fitness", amountCents: 4500, planningCategory: "Memberships", accountId: null, firstPayment: "2027-01-05" };

beforeEach(async () => {
  vi.resetModules();
  folder = mkdtempSync(join(tmpdir(), "toy-expected-charges-"));
  vi.stubEnv("LOCALAPPDATA", folder);
  const { openRepo } = await import("../../server/db/openDb.js");
  repo = openRepo();
  service = (await import("../../server/services/expectedChargesService.js")).expectedChargesService;
  repo.createPlan({ id: "plan-2026", name: "2026", startDate: "2026-01-01", endDate: "2026-12-31" });
  repo.setBudgetLine({ planId: "plan-2026", planningCategory: "Memberships", period: null, amountCents: 10_000 });
  repo.upsertAccounts([{ id: "toy-checking", name: "Toy checking", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" }]);
});

afterEach(() => {
  repo?.connection().close();
  vi.unstubAllEnvs();
  if (folder) rmSync(folder, { recursive: true, force: true });
});

const svc = () => service(() => clock.now);

test("a charge on a budget line, starting today or later, is saved and listed", () => {
  const saved = svc().add({ ...GYM, accountId: "toy-checking" });
  expect(saved).toMatchObject({ label: "Northgate Fitness", amountCents: 4500, accountId: "toy-checking", dayOfMonth: 5, startMonth: "2027-01" });
  expect(svc().add({ ...GYM, firstPayment: "2026-12-11" })).toMatchObject({ startMonth: "2026-12", dayOfMonth: 11 });
  expect(svc().list()).toHaveLength(2);
});

test("a line not in the budget, Charity, an unknown account or a past first payment is refused, and nothing is saved", () => {
  expect(() => svc().add({ ...GYM, planningCategory: "Made Up Line" })).toThrow("That budget line is not in your budget. Pick one of your budget lines for this charge.");
  expect(() => svc().add({ ...GYM, accountId: "no-such-account" })).toThrow("That account could not be found. Pick another, or leave Paid from empty.");
  expect(() => svc().add({ ...GYM, firstPayment: "2026-12-10" })).toThrow("The first payment is in the past. Pick today or a later date.");
  expect(() => svc().add({ ...GYM, amountCents: -1 })).toThrow("Enter an amount above zero, like 45 or 45.00.");
  expect(svc().list()).toEqual([]);
});

test("an edit may keep a first payment that has since passed, but not move it into the past", () => {
  const saved = svc().add(GYM);
  clock.now = new Date(2027, 2, 1, 12);
  try {
    expect(svc().update(saved.id, { ...GYM, amountCents: 5000 })).toMatchObject({ amountCents: 5000, startMonth: "2027-01" });
    expect(() => svc().update(saved.id, { ...GYM, firstPayment: "2027-02-05" })).toThrow("The first payment is in the past. Pick today or a later date.");
  } finally {
    clock.now = new Date(2026, 11, 11, 12);
  }
});

test("a removed charge leaves the list and cannot be changed again", () => {
  const saved = svc().add(GYM);
  svc().remove(saved.id);
  expect(svc().list()).toEqual([]);
  expect(() => svc().remove(saved.id)).toThrow("That expected charge no longer exists.");
  expect(() => svc().update(saved.id, GYM)).toThrow("That expected charge no longer exists.");
});
