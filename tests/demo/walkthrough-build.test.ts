import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { buildDemo, householdOf } from "../../demo/household.js";
import { SAMPLE_BUILD_KEY, SAMPLE_STAMP_KEY, SAMPLE_WALKTHROUGH_KEY } from "../../src/domain/sample-data.js";
import { localDateIso } from "../../src/domain/period.js";

// The builder runs as its own process, as it does from the command line, into a made-up
// folder in the temp folder. The walk-through build writes the interview's answers and nothing else.
const savedLocal = process.env.LOCALAPPDATA;
let root: string;

function build(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", "demo/build-sample-db.ts", ...args], {
    env: { ...process.env, LOCALAPPDATA: join(root, "local") },
    encoding: "utf8",
  });
}

/** Opens the built database through the app's own services. */
async function open(dest: string) {
  vi.resetModules();
  process.env.LOCALAPPDATA = dest;
  const { openRepo } = await import("../../server/db/openDb.js");
  const settings = await import("../../server/services/settingsService.js");
  const { getSalarySettings } = await import("../../server/services/salarySettingsService.js");
  return { repo: openRepo(), settings, getSalarySettings };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "walkthrough-build-"));
});
afterEach(() => { process.env.LOCALAPPDATA = savedLocal; });

describe("the walk-through build", () => {
  it("writes the answers and nothing else", async () => {
    const dest = join(root, "sample");
    const r = build("--walkthrough", "--test-dir", dest);
    expect(r.status, r.stderr).toBe(0);
    const today = localDateIso();
    const demo = buildDemo({ endMonth: today.slice(0, 7), through: today });
    const { repo, settings, getSalarySettings } = await open(dest);
    expect(settings.getHousehold()).toEqual(householdOf(demo.people));
    expect(settings.getTaxProfile()).toEqual({ filingStatus: demo.salary.filingStatus, children: demo.salary.children });
    const salary = getSalarySettings();
    expect(salary.currentSalary).toEqual(demo.salary.current);
    expect(salary.paySchedule).toEqual(demo.salary.paySchedule);
    const pot = settings.getCharityPotStored();
    expect(pot?.on).toBe(demo.pot.on);
    expect(pot?.name).toBe(demo.pot.name);
    expect(pot?.kind).toBe(demo.pot.kind);
    expect(repo.getSetting("holiday_us_national")).toBe("true");

    expect(repo.getAccounts()).toEqual([]);
    expect(repo.getTransactions()).toEqual([]);
    expect(repo.getAccountBalances()).toEqual([]);
    expect(repo.listPlans()).toEqual([]);
    expect(repo.listWishlistItems()).toEqual([]);
    expect(repo.listGoals()).toEqual([]);
    const progress = settings.getSetupProgress();
    expect(Object.values(progress)).not.toContain("done");
    expect(progress.finishedAt).toBeUndefined();
    // No yearly bills or raises either.
    const db = new Database(join(dest, "skallary", "finance.db"), { readonly: true });
    try {
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'yearly%' OR name LIKE '%raise%')").pluck().all() as string[];
      expect(tables.length).toBeGreaterThan(0);
      for (const t of tables) expect(db.prepare(`SELECT count(*) FROM ${t}`).pluck().get(), t).toBe(0);
    } finally {
      db.close();
    }
  });

  it("prefills the salary's start with the month of the first generated paycheck, and rewrites no pay", async () => {
    const dest = join(root, "sample");
    expect(build("--walkthrough", "--test-dir", dest).status).toBe(0);
    const today = localDateIso();
    const demo = buildDemo({ endMonth: today.slice(0, 7), through: today });
    const firstPaycheckMonth = demo.transactions.filter((t) => t.sourceCategory === "Paychecks").map((t) => t.date.slice(0, 7)).sort()[0];
    const { getSalarySettings } = await open(dest);
    const prefilled = getSalarySettings().currentSalary!;
    expect(prefilled.fromPeriod).toBe(firstPaycheckMonth);
    // Twenty-four months back, so a start this early is the first month of the history, not a typed answer.
    expect(firstPaycheckMonth).toBe(demo.firstMonth);
    expect(prefilled).toEqual(demo.salary.current);
  });

  it("is stamped as sample and as walk-through", async () => {
    const dest = join(root, "sample");
    expect(build("--walkthrough", "--test-dir", dest).status).toBe(0);
    const { repo } = await open(dest);
    expect(repo.getSetting(SAMPLE_STAMP_KEY)).toBe("true");
    expect(repo.getSetting(SAMPLE_WALKTHROUGH_KEY)).toBe("true");
  });

  it("each build carries its own build mark, so an open page can tell it was rebuilt", () => {
    const dest = join(root, "sample");
    const mark = () => {
      const db = new Database(join(dest, "skallary", "finance.db"), { readonly: true });
      try {
        return db.prepare("SELECT value FROM app_settings WHERE key = ?").pluck().get(SAMPLE_BUILD_KEY) as string | undefined;
      } finally {
        db.close();
      }
    };
    expect(build("--walkthrough", "--test-dir", dest).status).toBe(0);
    const first = mark();
    expect(build("--walkthrough", "--test-dir", dest).status).toBe(0);
    const second = mark();
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    const filled = join(root, "filled-mark");
    expect(build("--test-dir", filled).status).toBe(0);
    const db = new Database(join(filled, "skallary", "finance.db"), { readonly: true });
    try {
      expect(db.prepare("SELECT value FROM app_settings WHERE key = ?").pluck().get(SAMPLE_BUILD_KEY)).toBeTruthy();
    } finally {
      db.close();
    }
  });

  it("the walk-through and the filled sample default to separate folders", () => {
    expect(build("--walkthrough").status).toBe(0);
    expect(build().status).toBe(0);
    const flag = (folder: string) => {
      const db = new Database(join(root, "local", folder, "skallary", "finance.db"), { readonly: true });
      try {
        return db.prepare("SELECT value FROM app_settings WHERE key = ?").pluck().get(SAMPLE_WALKTHROUGH_KEY) ?? null;
      } finally {
        db.close();
      }
    };
    expect(flag("skallary-walkthrough")).toBe("true");
    expect(flag("skallary-sample")).toBeNull();
  });

  it("--if-needed keeps a filled sample, and replaces a walk-through left in its folder", () => {
    const dest = join(root, "filled");
    const db = () => new Database(join(dest, "skallary", "finance.db"), { readonly: true });
    const read = () => {
      const d = db();
      try {
        const get = (k: string) => d.prepare("SELECT value FROM app_settings WHERE key = ?").pluck().get(k) ?? null;
        return { mark: get(SAMPLE_BUILD_KEY), walkthrough: get(SAMPLE_WALKTHROUGH_KEY), accounts: d.prepare("SELECT count(*) FROM accounts").pluck().get() as number };
      } finally {
        d.close();
      }
    };
    // A walk-through left where the filled sample lives (a sample from before the folders split).
    expect(build("--walkthrough", "--test-dir", dest).status).toBe(0);
    expect(read().walkthrough).toBe("true");
    expect(build("--if-needed", "--test-dir", dest).status).toBe(0);
    const filled = read();
    expect(filled.walkthrough).toBeNull();
    expect(filled.accounts).toBeGreaterThan(0);
    // A filled sample is kept as it is.
    const r = build("--if-needed", "--test-dir", dest);
    expect(r.status).toBe(0);
    expect(read().mark).toBe(filled.mark);
  });

  it("the filled build holds two years, the earlier budgets, and each yearly payment once", async () => {
    const dest = join(root, "filled-history");
    const r = build("--test-dir", dest, "--end-month", "2026-10");
    expect(r.status, r.stderr).toBe(0);
    const { repo } = await open(dest);
    expect(repo.listPlans().map((p) => p.id).sort()).toEqual(["demo-2024", "demo-2025", "demo-2026"]);
    const rows = repo.getTransactions();
    expect(new Set(rows.map((t) => t.sourceTransactionId)).size).toBe(rows.length);
    // Twenty-four months of everything but the water bill, which is also paid for the first year's earlier due months.
    expect(new Set(rows.filter((t) => t.merchant !== "Hillside Water Utility").map((t) => t.date.slice(0, 7))).size).toBe(24);
    expect(rows.filter((t) => t.merchant === "Homestead Renters Mutual").map((t) => t.date).sort()).toEqual(["2025-08-05", "2026-08-05"]);
    expect(rows.filter((t) => t.merchant !== "Hillside Water Utility").every((t) => t.date >= "2024-11-01")).toBe(true);
    expect(rows.filter((t) => !t.sourceCategory)).toHaveLength(10);
  });

  it("the filled build is not marked as a walk-through", async () => {
    const dest = join(root, "filled");
    expect(build("--test-dir", dest).status).toBe(0);
    const { repo } = await open(dest);
    expect(repo.getSetting(SAMPLE_WALKTHROUGH_KEY)).toBeNull();
  });

  it("refuses a destination holding an unstamped database", () => {
    const dest = join(root, "other");
    const file = join(dest, "skallary", "finance.db");
    mkdirSync(join(dest, "skallary"), { recursive: true });
    const db = new Database(file);
    db.exec("CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    db.close();
    const hash = () => createHash("sha256").update(readFileSync(file)).digest("hex");
    const before = hash();
    expect(build("--walkthrough", "--test-dir", dest).status).toBe(2);
    expect(hash()).toBe(before);
  });
});
