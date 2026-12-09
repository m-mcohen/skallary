import { afterAll, beforeAll, expect, test } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { householdExtras, STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { netWorthCents } from "../../src/domain/networth";
import { maaserLedger } from "../../src/domain/maaser-pot";
import { activeSetupStepIds } from "../../src/domain/setup-progress";
let repo: import("../../src/data/repo.node").NodeRepository;
let features: typeof import("../../server/services/householdFeaturesService");
let layout: typeof import("../../server/services/layoutService");
let read: typeof import("../../server/services/readService");
let capture: () => unknown;
const now = () => new Date(2026, 10, 22, 12);
beforeAll(async () => {
  const dest = mkdtempSync(join(tmpdir(), "legacy-extras-"));
  const result = spawnSync(process.execPath, ["--import", "tsx", "demo/build-sample-db.ts", "--test-dir", dest, "--end-month", "2026-11"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  process.env.LOCALAPPDATA = dest;
  repo = (await import("../../server/db/openDb")).openRepo();
  features = await import("../../server/services/householdFeaturesService");
  layout = await import("../../server/services/layoutService");
  read = await import("../../server/services/readService");
  repo.setSetting("setup_progress", JSON.stringify({ household: "done", charity: "skipped", finishedAt: "2026-10-15T12:00:00.000Z" }));
  const { preparedInputs } = await import("../../server/services/seedBudgetService");
  const { yearlyCostsService } = await import("../../server/services/yearlyCostsService");
  const { spendingReport } = await import("../../server/services/spendingService");
  const { forecastReport, whatIfCheck } = await import("../../server/services/answersService");
  const { getSetupProgress, getIncludePartnerAccounts } = await import("../../server/services/settingsService");
  const { getFirstSteps } = await import("../../server/services/firstStepsService");
  capture = () => {
    const salary = read.getSalarySettings(); const accounts = read.getAccounts(); const balances = read.getAccountBalances();
    const inputs = preparedInputs();
    const plan = repo.listPlans().find((p) => p.id === "demo-2026")!;
    const scenario = read.listScenarios(plan.id)[0];
    return {
      salary, accounts, balances, inputs,
      netWorth: netWorthCents(accounts, balances, getIncludePartnerAccounts()),
      pot: maaserLedger({ prepared: inputs.prepared, accounts, mapping: inputs.mapping, marks: inputs.marks, maaserRate: salary.maaserRate, pot: salary.pot, from: "2026-01-01", to: "2026-11-22", availableCents: null }),
      projection: yearlyCostsService(now).householdProjection(),
      spending: spendingReport({ year: 2026 }, now),
      forecast: forecastReport({}, now),
      whatif: whatIfCheck({ name: scenario.name }, now),
      progress: getSetupProgress(), firstStepsEnabled: getFirstSteps().enabled,
    };
  };
}, 60000);
afterAll(() => repo?.connection().close());
const data = () => {
  const db = repo.connection();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all().filter((row: any) => name !== "app_settings" || !["household_features", "page_layout"].includes(row.key))]));
};
test("a finished legacy household reads every extra on without writes or a new unfinished step", () => {
  const before = data(); const figures = capture();
  expect(householdExtras(features.getHouseholdFeatures(), layout.getPageLayout())).toEqual({ ...ON, goals: true, whatif: true });
  expect(repo.getSetting("household_features")).toBeNull();
  expect(activeSetupStepIds({ ...ON, goals: true, whatif: true }, { finishedAt: "2026-10-15T12:00:00.000Z" })).not.toContain("features");
  expect((figures as any).firstStepsEnabled).toBe(false);
  expect(capture()).toEqual(figures); expect(data()).toEqual(before);
});
test("every extra off and on retains complete financial results and all saved data", () => {
  const before = data(); const figures = capture();
  for (const key of Object.keys(ON)) {
    features.setHouseholdFeatures({ ...ON, [key]: false });
    expect(capture()).toEqual(figures); expect(data()).toEqual(before);
    features.setHouseholdFeatures(ON);
    expect(capture()).toEqual(figures); expect(data()).toEqual(before);
  }
  for (const key of ["goals", "whatif"]) {
    layout.setPageLayout({ hidden: [key], order: {} });
    // The first steps view follows visibility. Legacy households keep it off, with no stored write.
    expect(capture()).toEqual(figures); expect(data()).toEqual(before);
    layout.setPageLayout({ hidden: [], order: {} });
    expect(capture()).toEqual(figures); expect(data()).toEqual(before);
  }
});
