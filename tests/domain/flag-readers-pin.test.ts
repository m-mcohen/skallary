// tests/domain/flag-readers-pin.test.ts
//
// What the places that read a row's flags without classify, and the two readers that work out a
// line name from a row's own category, return today, on invented rows. Written before they were
// changed to read the HSA's role; with no HSA the snapshots must never move.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareTransactions } from "../../src/domain/pipeline";
import { billOccurrences, projectYearlyCosts, type ProjectionInput } from "../../src/domain/yearly-costs";
import { toRows } from "../../src/domain/transactions-view";
import { detectRecurring } from "../../src/domain/recurring";
import { proposeBills } from "../../src/domain/yearly-proposals";
import { renameMap } from "../../src/domain/merchants";
import { NO_HEALTH_POT } from "../../src/domain/pots/health-pot";
import { PIN_TODAY, pinAccounts, pinAdjustments, pinBills, pinMapping, pinRows, pinRules } from "./prepare-pin-fixture";

const prepared = () => prepareTransactions(pinRows(), { rules: pinRules, adjustments: pinAdjustments, accounts: pinAccounts, mapping: pinMapping, health: NO_HEALTH_POT });

function projection(): ProjectionInput {
  return {
    from: "2025-01", to: "2026-12", today: PIN_TODAY, bills: pinBills, terms: [], events: [], raises: [], holidays: [], calendars: [],
    txns: prepared(), accounts: pinAccounts, renames: renameMap([]),
  };
}

test("the yearly bills matcher", () => {
  expect(projectYearlyCosts(projection())).toMatchSnapshot();
  expect(billOccurrences(projection())).toMatchSnapshot();
});

test("the needs-a-category test on Transactions", () => {
  expect(toRows(prepared(), pinAccounts, pinMapping).map((r) => [r.txn.sourceTransactionId, r.needsCategory])).toMatchSnapshot();
});

test("the recurring series' line names", () => {
  const series = detectRecurring(prepared(), pinMapping, PIN_TODAY, []);
  expect(series.map((s) => [s.key, s.cadence, s.planningCategory])).toMatchSnapshot();
});

test("the yearly bill suggestions", () => {
  const rows = prepared();
  const series = detectRecurring(rows, pinMapping, PIN_TODAY, []);
  expect(proposeBills({ series, prepared: rows, mapping: pinMapping, choices: [], bills: [], renames: renameMap([]), today: PIN_TODAY })).toMatchSnapshot();
});

describe_server();

function describe_server() {
  let folder: string;
  beforeEach(() => {
    vi.resetModules();
    folder = mkdtempSync(join(tmpdir(), "toy-flag-readers-"));
    vi.stubEnv("LOCALAPPDATA", folder);
  });
  afterEach(async () => {
    const { openRepo } = await import("../../server/db/openDb.js");
    openRepo().connection().close();
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  });

  async function seed() {
    const { openRepo } = await import("../../server/db/openDb.js");
    const repo = openRepo();
    repo.upsertAccounts(pinAccounts);
    repo.upsertTransactions(pinRows());
    for (const { id: _id, ...rule } of pinRules) repo.addCategorizationRule(rule);
    for (const a of pinAdjustments) repo.addTransactionAdjustment(a);
    for (const [from, to] of Object.entries(pinMapping)) repo.setCategoryMapping(from, to);
    return repo;
  }

  test("the charge list for one yearly bill", async () => {
    await seed();
    const { yearlyCostsRepository } = await import("../../server/repositories/yearlyCostsRepository.js");
    const { yearlyCostsService } = await import("../../server/services/yearlyCostsService.js");
    const { id: _id, createdAt: _c, archivedAt: _a, ...bill } = pinBills[0];
    const saved = yearlyCostsRepository().addBill(bill);
    expect(yearlyCostsService(() => new Date(2026, 5, 30, 12)).chargesFor(saved.id)).toMatchSnapshot();
  });

  test("the review queue", async () => {
    await seed();
    const { getUncategorized } = await import("../../server/services/connectorService.js");
    expect(getUncategorized().map((t) => t.sourceTransactionId).sort()).toMatchSnapshot();
  });
}
