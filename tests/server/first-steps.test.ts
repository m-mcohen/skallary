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

test("a household that leaves setup with an account never sees the bank step, and it stays decided", async () => {
  const { steps, settings, repo } = await load();
  repo.upsertAccounts([{
    id: "a1", name: "Checking", type: "checking", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me",
  }]);
  steps.beginFirstSteps();
  settings.markSetupFinished("2026-11-02T00:00:00.000Z");
  expect(steps.getFirstSteps().steps.map((s) => s.id)).not.toContain("accounts");
  expect(steps.getFirstSteps().steps.map((s) => s.id)).not.toContain("accounts");
  expect(JSON.parse(stored(repo)!).accountsStep).toBe(false);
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

