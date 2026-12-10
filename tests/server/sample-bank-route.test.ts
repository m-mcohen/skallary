import { API_VERSION } from "../../server/api/contract.js";
import { reopenInstruction } from "../../server/idleStop.js";
import { sampleStartFile } from "../../server/platform.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { SAMPLE_BUILD_KEY, SAMPLE_STAMP_KEY, SAMPLE_WALKTHROUGH_KEY } from "../../src/domain/sample-data.js";
import { localDateIso } from "../../src/domain/period.js";
import { addMonths } from "../../src/domain/scenario.js";
import { sampleGoalTargetDate } from "../../server/services/sampleBankService.js";

// A server on its own made-up database in the temp folder (the pattern in
// tests/server/sample-instance.test.ts). The modules are loaded afresh each time, so each
// server reads its own stamp and walk-through flag.
type Kind = "real" | "filled" | "walkthrough";

async function serve(kind: Kind): Promise<{ server: Server; url: string; repo: Awaited<ReturnType<typeof import("../../server/db/openDb.js")["openRepo"]>> }> {
  vi.resetModules();
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "sample-bank-route-"));
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  if (kind !== "real") repo.setSetting(SAMPLE_STAMP_KEY, "true");
  if (kind === "walkthrough") repo.setSetting(SAMPLE_WALKTHROUGH_KEY, "true");
  if (kind !== "real") repo.setSetting(SAMPLE_BUILD_KEY, `build-${kind}`);
  const { buildApp } = await import("../../server/app.js");
  return new Promise((resolve) => {
    const server = buildApp().listen(0, "127.0.0.1", () =>
      resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, repo }));
  });
}

const load = (url: string) => fetch(`${url}/api/sample/bank`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });

describe("the sample bank route", () => {
  const savedLocal = process.env.LOCALAPPDATA;
  afterEach(() => { process.env.LOCALAPPDATA = savedLocal; });

  it("says whether it is the sample and the walk-through", async () => {
    for (const [kind, expected] of [
      ["real", { sample: false, walkthrough: false, apiVersion: API_VERSION }],
      ["filled", { sample: true, walkthrough: false, apiVersion: API_VERSION }],
      ["walkthrough", { sample: true, walkthrough: true, apiVersion: API_VERSION }],
    ] as const) {
      const { server, url } = await serve(kind);
      try {
        expect(await (await fetch(`${url}/api/instance`)).json(), kind).toEqual(expected);
      } finally {
        server.close();
      }
    }
  });

  it("the sample's health answer names its build; a real install's is unchanged", async () => {
    for (const [kind, expected] of [
      ["real", { ok: true, reopen: reopenInstruction("app") }],
      ["filled", { ok: true, build: "build-filled", reopen: reopenInstruction("filled-sample") }],
      ["walkthrough", { ok: true, build: "build-walkthrough", reopen: reopenInstruction("walkthrough-sample") }],
    ] as const) {
      const { server, url } = await serve(kind);
      try {
        expect(await (await fetch(`${url}/api/health`)).json(), kind).toEqual(expected);
      } finally {
        server.close();
      }
    }
  });

  it("a real server does not build the demo household when it starts", async () => {
    let built = false;
    vi.doMock("../../demo/household.js", async (importOriginal) => {
      built = true;
      return importOriginal();
    });
    try {
      const { server } = await serve("real");
      server.close();
      expect(built).toBe(false);
    } finally {
      vi.doUnmock("../../demo/household.js");
    }
  });

  it("loads on a walk-through sample", async () => {
    const { server, url, repo } = await serve("walkthrough");
    try {
      const res = await load(url);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.accounts).toBeGreaterThan(0);
      expect(body.transactions).toBeGreaterThan(0);
      expect(repo.getAccounts()).toHaveLength(body.accounts);
      expect(repo.getTransactions()).toHaveLength(body.transactions);
      // A year that runs up to today, never past it.
      const today = localDateIso();
      const last = repo.getTransactions().map((t) => t.date).sort().at(-1)!;
      expect(last <= today).toBe(true);
      expect(last.slice(0, 7) >= addMonths(today.slice(0, 7), -1)).toBe(true);
    } finally {
      server.close();
    }
  });

  it("the loaded sample bank leaves exactly ten rows in the review list, eight in the latest month and two older", async () => {
    const { server, url } = await serve("walkthrough");
    try {
      expect((await load(url)).status).toBe(200);
      const { demoReviewRowIds } = await import("../demo.js");
      const queue = await (await fetch(`${url}/api/transactions/uncategorized`)).json() as { sourceTransactionId: string; date: string }[];
      expect(queue.map((t) => t.sourceTransactionId).sort()).toEqual(demoReviewRowIds().sort());
      const latest = queue.map((t) => t.date.slice(0, 7)).sort().at(-1)!;
      expect(latest).toBe(localDateIso().slice(0, 7));
      expect(queue.filter((t) => t.date.startsWith(latest))).toHaveLength(8);
      expect(queue.filter((t) => !t.date.startsWith(latest))).toHaveLength(2);
    } finally {
      server.close();
    }
  });

  it("the loaded sample bank brings one invented emergency fund goal, funded from the savings account, and no budget", async () => {
    const { server, url, repo } = await serve("walkthrough");
    try {
      expect((await load(url)).status).toBe(200);
      const goals = repo.listGoals();
      expect(goals).toHaveLength(1);
      expect(goals[0].goalType).toBe("emergency_fund");
      expect(goals[0].archivedAt).toBeNull();
      const links = repo.listGoalAccountLinks();
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({ goalId: goals[0].id, accountId: "demo-savings", mode: "fixed" });
      const slice = links[0].amountCents!;
      const savings = repo.getAccountBalances().filter((b) => b.accountId === "demo-savings").sort((a, b) => a.asOf.localeCompare(b.asOf)).at(-1)!;
      // Some progress, not finished, and no more than the account holds.
      expect(slice).toBeGreaterThan(0);
      expect(slice).toBeLessThan(goals[0].targetAmountCents);
      expect(slice).toBeLessThanOrEqual(savings.balanceCents);
      // The walk-through still sets the budget up live.
      expect(repo.listPlans()).toEqual([]);
      expect(repo.listWishlistItems()).toEqual([]);
    } finally {
      server.close();
    }
  });

  it("the sample goal has a target date 18 months after the load, so the card shows a plan and the date is never in the past", async () => {
    const { server, url, repo } = await serve("walkthrough");
    try {
      // The clock is pinned, so the server's load and this test agree on the day even across midnight.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 0));
      const today = localDateIso();
      expect((await load(url)).status).toBe(200);
      const target = repo.listGoals()[0].targetDate!;
      expect(target).toBe(sampleGoalTargetDate(today));
      expect(target > today).toBe(true);
      // A monthly plan is set, so the card does not say "No plan yet".
      expect(repo.listGoals()[0].plannedMonthlyCents).toBe(50000);
      expect(today).toBe("2026-12-31");
      expect(target).toBe("2028-06-01");
      expect(sampleGoalTargetDate("2026-12-10")).toBe("2028-06-01");
      expect(sampleGoalTargetDate("2026-08-31")).toBe("2028-02-01");
    } finally {
      vi.useRealTimers();
      server.close();
    }
  });

  it("a second load adds no second goal", async () => {
    const { server, url, repo } = await serve("walkthrough");
    try {
      expect((await load(url)).status).toBe(200);
      expect((await load(url)).status).toBe(409);
      expect(repo.listGoals()).toHaveLength(1);
      expect(repo.listGoalAccountLinks()).toHaveLength(1);
    } finally {
      server.close();
    }
  });

  it("the refused loads leave no goal", async () => {
    for (const kind of ["real", "filled"] as const) {
      const { server, url, repo } = await serve(kind);
      try {
        expect((await load(url)).status, kind).toBe(403);
        expect(repo.listGoals(), kind).toEqual([]);
      } finally {
        server.close();
      }
    }
  });

  it("refuses on a real install", async () => {
    const { server, url, repo } = await serve("real");
    try {
      const res = await load(url);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ ok: false, error: "Only the sample can load the sample bank." });
      expect(repo.getAccounts()).toHaveLength(0);
    } finally {
      server.close();
    }
  });

  it("refuses on the filled sample", async () => {
    const { server, url, repo } = await serve("filled");
    try {
      const res = await load(url);
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe(`The sample bank loads only at the start of a walk-through. Start one with ${sampleStartFile()}.`);
      expect(repo.getAccounts()).toHaveLength(0);
    } finally {
      server.close();
    }
  });

  it("second call answers 409 and adds nothing", async () => {
    const { server, url, repo } = await serve("walkthrough");
    try {
      expect((await load(url)).status).toBe(200);
      const before = [repo.getAccounts().length, repo.getTransactions().length];
      const res = await load(url);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ ok: false, error: "The sample bank is already loaded." });
      expect([repo.getAccounts().length, repo.getTransactions().length]).toEqual(before);
    } finally {
      server.close();
    }
  });
});
