// tests/server/first-steps.test.ts -- the first steps checklist: service and routes, on temporary databases.
// Each case gets its own database, so what one case stored never reaches another.
import { afterEach, expect, test, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.setConfig({ testTimeout: 60000 });
let server: Server | null = null;

afterEach(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((err) => (err ? reject(err) : resolve())));
  server = null;
});

/** A new temporary database, and the services opened on it. Loading the app can be slow when the whole suite runs at once. */
async function load() {
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "fin-first-steps-"));
  return {
    steps: await import("../../server/services/firstStepsService.js"),
    settings: await import("../../server/services/settingsService.js"),
    layout: await import("../../server/services/layoutService.js"),
    repo: (await import("../../server/repositories/sqliteFinanceRepository.js")).sqliteFinanceRepository(),
  };
}
const stored = (repo: { getSetting(k: string): string | null }) => repo.getSetting("first_steps");

test("a household set up before this version never gets the card, even through begin", async () => {
  const { steps, settings, repo } = await load();
  settings.markSetupFinished("2026-11-01T00:00:00.000Z");
  steps.beginFirstSteps();
  const view = steps.getFirstSteps();
  expect(view.enabled).toBe(false);
  expect(view.show).toBe(false);
  expect(stored(repo)).toBeNull();
});

test("Next on the bank step with nothing connected does not hide the bank step", async () => {
  const { steps, settings } = await load();
  settings.setSetupStep("banks", "done");
  steps.beginFirstSteps();
  settings.markSetupFinished("2026-11-02T00:00:00.000Z");
  const view = steps.getFirstSteps();
  expect(view.steps[0]).toMatchObject({ id: "accounts", done: false });
  expect(view.show).toBe(true);
});

const checking = {
  id: "a1", name: "Checking", type: "checking", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me",
} as const;
/** The end of the interview, as the app does it: the budget is made and the step list decided. */
async function finishSetup() {
  const settings = await import("../../server/services/settingsService.js");
  settings.setSetupStep("features", "done");
  settings.setSetupStep("household", "done");
  (await import("../../server/services/setupService.js")).setupService().finishSetup();
}

test("a household that leaves setup with an account never sees the bank step, and it stays decided", async () => {
  const { steps, repo } = await load();
  steps.beginFirstSteps();
  repo.upsertAccounts([{ ...checking }]);
  await finishSetup();
  expect(JSON.parse(stored(repo)!).accountsStep).toBe(false);
  expect(steps.getFirstSteps().steps.map((s) => s.id)).not.toContain("accounts");
});

test("a household that leaves setup with nothing keeps the bank step after its first account arrives", async () => {
  const { steps, repo } = await load();
  steps.beginFirstSteps();
  await finishSetup();
  expect(steps.getFirstSteps().steps[0]).toMatchObject({ id: "accounts", done: false });
  // The facts change: an account arrives. The step stays on the list and ticks.
  repo.upsertAccounts([{ ...checking }]);
  expect(steps.getFirstSteps().steps[0]).toMatchObject({ id: "accounts", done: true });
  expect(JSON.parse(stored(repo)!).accountsStep).toBe(true);
});

test("a household that already has accounts and transactions is never enrolled, whatever markers exist", async () => {
  const { steps, repo } = await load();
  repo.upsertAccounts([{ ...checking }]);
  steps.beginFirstSteps();
  expect(stored(repo)).toBeNull();
  repo.upsertTransactions([{
    sourceTransactionId: "t1", accountId: "a1", date: "2026-11-01", amountCents: -1000, sourceCategory: "Groceries",
    merchant: null, isTransfer: false, sourceUpdatedAt: null, payee: "Store",
  } as never]);
  steps.beginFirstSteps();
  expect(stored(repo)).toBeNull();
  expect(steps.getFirstSteps().enabled).toBe(false);
});

test("a stored first steps value that cannot be read does not block a new household's card", async () => {
  const { steps, repo } = await load();
  repo.setSetting("first_steps", "{not json");
  steps.beginFirstSteps();
  expect(JSON.parse(stored(repo)!)).toMatchObject({ enabled: true });
});

test("reading the first steps never writes the stored choice", async () => {
  const { steps, settings, repo } = await load();
  steps.beginFirstSteps();
  // Setup finished without the step list being decided (the end of setup did not run here).
  settings.markSetupFinished("2026-11-02T00:00:00.000Z");
  const before = stored(repo);
  steps.getFirstSteps();
  steps.getFirstSteps();
  expect(stored(repo)).toBe(before);
});

test("the budget step ticks for a budget change from a month on, and not for an income line", async () => {
  const { steps, repo } = await load();
  steps.beginFirstSteps();
  await finishSetup();
  const budget = () => steps.getFirstSteps().steps.find((s) => s.id === "budget")!.done;
  const plan = repo.listPlans()[0];
  expect(budget()).toBe(false);
  repo.setBudgetLine({ planId: plan.id, planningCategory: "Paychecks", period: null, amountCents: 500000 });
  expect(budget()).toBe(false);
  repo.changeLineFrom(plan.id, "Groceries", plan.endDate.slice(0, 7), 10000);
  expect(budget()).toBe(true);
});

test("a new household: off until begin, begin does not undo a hide, switching on clears a dismissal, and the layout mark ticks", async () => {
  const { steps, repo } = await load();
  expect(steps.getFirstSteps().enabled).toBe(false);
  steps.beginFirstSteps();
  expect(steps.getFirstSteps().enabled).toBe(true);
  steps.setFirstSteps({ enabled: false });
  steps.beginFirstSteps();
  expect(steps.getFirstSteps().enabled).toBe(false);
  steps.setFirstSteps({ dismissed: true });
  steps.setFirstSteps({ enabled: true });
  expect(JSON.parse(stored(repo)!)).toMatchObject({ enabled: true, dismissed: false });
  expect(steps.getFirstSteps().steps.find((s) => s.id === "layout")!.done).toBe(false);
  steps.markLayoutOpened();
  expect(steps.getFirstSteps().steps.find((s) => s.id === "layout")!.done).toBe(true);
});

test("the card shows only after setup is finished", async () => {
  const { steps, settings } = await load();
  steps.beginFirstSteps();
  expect(steps.getFirstSteps().show).toBe(false);
  settings.markSetupFinished("2026-11-02T00:00:00.000Z");
  expect(steps.getFirstSteps().show).toBe(true);
});

test("a hidden page's step is left out, from the saved page layout", async () => {
  const { steps, settings, layout } = await load();
  steps.beginFirstSteps();
  settings.markSetupFinished("2026-11-02T00:00:00.000Z");
  layout.setPageLayout({ hidden: ["goals"], order: {} });
  expect(steps.getFirstSteps().steps.map((s) => s.id)).not.toContain("goal");
});

test("a plain GET and skl first-steps --dry-run leave the stored choice untouched", async () => {
  const { steps, settings, repo } = await load();
  steps.beginFirstSteps();
  settings.markSetupFinished("2026-11-02T00:00:00.000Z");
  const before = stored(repo);
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>((resolve) => {
    server = buildApp().listen(0, "127.0.0.1", () => resolve());
  });
  const baseUrl = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  expect((await fetch(`${baseUrl}/api/first-steps`)).status).toBe(200);
  expect(stored(repo)).toBe(before);
  const { runAppVerb } = await import("../../cli/app-verbs.js");
  const out: string[] = [];
  await runAppVerb(["first-steps", "--dry-run"], { base: baseUrl, dryRun: true, out: (l) => out.push(l) }, "2026-11-20");
  expect(out.at(-1)).toMatch(/^\d of \d done\.$/);
  expect(stored(repo)).toBe(before);
});

test("the routes: read, switch, begin, layout-opened, and a refused value is a 400", async () => {
  const { repo } = await load();
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>((resolve) => {
    server = buildApp().listen(0, "127.0.0.1", () => resolve());
  });
  const baseUrl = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  const get = await fetch(`${baseUrl}/api/first-steps`);
  expect(get.status).toBe(200);
  expect(await get.json()).toMatchObject({ enabled: false, show: false });
  const begin = await fetch(`${baseUrl}/api/first-steps/begin`, { method: "POST" });
  expect(begin.status).toBe(204);
  const put = await fetch(`${baseUrl}/api/settings/first-steps`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dismissed: true }),
  });
  expect(put.status).toBe(200);
  expect(await put.json()).toMatchObject({ enabled: true, dismissed: true });
  const opened = await fetch(`${baseUrl}/api/first-steps/layout-opened`, { method: "POST" });
  expect(opened.status).toBe(204);
  expect(JSON.parse(stored(repo)!).layoutOpened).toBe(true);
  const bad = await fetch(`${baseUrl}/api/settings/first-steps`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: "yes" }),
  });
  expect(bad.status).toBe(400);
  expect(await bad.json()).toEqual({ error: "First steps are either shown or hidden." });
});

