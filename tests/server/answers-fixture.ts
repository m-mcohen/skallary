// An invented household for the skl forecast, skl runway and skl what-if check tests: a temp
// database under a fresh LOCALAPPDATA, built through the app's own routes and repository, then a
// real server on a free port. Dated from today, as the screens are: this year's and next year's
// budget (so later months read next year's), a dated budget change, a big month, a salary and a
// tax profile, a goal, and a what-if with one row on and one off.
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localDateIso } from "../../src/domain/period.js";
import { addMonths } from "../../src/domain/scenario.js";
import type { WhatIf } from "../../src/domain/what-if.js";

export interface AnswersFixture {
  server: Server;
  origin: string;
  planId: string;
  today: string;
  close(): Promise<void>;
}

export async function startAnswersFixture(prefix: string): Promise<AnswersFixture> {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), prefix));
  const { buildApp } = await import("../../server/app.js");
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  const today = localDateIso();
  const year = Number(today.slice(0, 4));
  const thisMonth = today.slice(0, 7);
  const P = `plan-${year}`;
  const P1 = `plan-${year + 1}`;

  const account = (id: string, name: string, type: string) => ({ id, name, type, institution: "Test Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" as const });
  repo.upsertAccounts([account("chk", "Everyday Checking", "checking"), account("card", "Rewards Card", "credit")]);
  repo.setAccountType("chk", "checking");
  repo.setAccountType("card", "credit");
  // The partner's own savings: left out of Drawable while their accounts are not included, as
  // the screens read accounts (GET /api/accounts), not as stored.
  repo.upsertAccounts([{ ...account("psav", "Partner Savings", "depository"), owner: "partner" as never }]);
  repo.setAccountType("psav", "depository");
  repo.setAccountOwner("psav", "partner");
  repo.setSetting("include_partner_accounts", "false");
  repo.upsertAccountBalances([
    { accountId: "chk", balanceCents: 2_000_000, asOf: `${today}T09:00:00.000Z` },
    { accountId: "card", balanceCents: -120_000, asOf: `${today}T09:00:00.000Z` },
    { accountId: "psav", balanceCents: 2_500_000, asOf: `${today}T09:00:00.000Z` },
  ]);
  repo.createPlan({ id: P, name: String(year), startDate: `${year}-01-01`, endDate: `${year}-12-31` });
  repo.createPlan({ id: P1, name: String(year + 1), startDate: `${year + 1}-01-01`, endDate: `${year + 1}-12-31` });
  for (const [plan, rent, groceries] of [[P, 250_000, 80_000], [P1, 260_000, 85_000]] as const) {
    repo.setBudgetLine({ planId: plan, planningCategory: "Rent", period: null, amountCents: rent });
    repo.setBudgetLine({ planId: plan, planningCategory: "Groceries", period: null, amountCents: groceries });
  }
  repo.changeLineFrom(P1, "Groceries", `${year + 1}-03`, 90_000);
  repo.addBigMonth({ planId: P1, planningCategory: "Gifts", month: `${year + 1}-06`, label: "Wedding gift", amountCents: 50_000 });
  repo.upsertGoal({ id: "g-house", name: "House", goalType: "savings", targetAmountCents: 6_000_000, targetDate: null, priority: 1, currentAmountCents: 0, plannedMonthlyCents: 40_000, notes: "", archivedAt: null });

  await new Promise<void>((resolve) => { (globalThis as { __answersServer?: Server }).__answersServer = buildApp().listen(0, "127.0.0.1", () => resolve()); });
  const server = (globalThis as { __answersServer?: Server }).__answersServer!;
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = async (method: string, path: string, body: unknown) => {
    const res = await fetch(origin + "/api" + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  };
  await send("POST", "/settings/income", { currentSalary: { kind: "gross", grossAnnualCents: 9_000_000, fromPeriod: `${year}-01` }, additionalSalary: null });
  await send("PUT", "/settings/tax", { filingStatus: "mfj", children: 1 });

  await send("POST", `/plans/${P}/what-ifs`, { id: "rent-up", name: "Rent up $200" });
  const rentUp: WhatIf = {
    scenarioId: "rent-up", salaryGrossAnnualCents: null, salaryFromPeriod: null,
    changes: [
      { id: "rent-up-change", position: 1, kind: "change", label: "Rent", planningCategory: "Rent", amountCents: 280_000, fromPeriod: addMonths(thisMonth, 1), untilPeriod: null, loan: null },
      { id: "rent-up-gym", position: 2, kind: "add", label: "Gym", planningCategory: "Gym", amountCents: 6_000, fromPeriod: addMonths(thisMonth, 1), untilPeriod: null, loan: null },
    ],
    rows: [
      { kind: "change", refId: "rent-up-change", position: 1, on: true },
      { kind: "change", refId: "rent-up-gym", position: 2, on: false },
      { kind: "goal-saving", refId: "g-house", position: 3, on: true },
    ],
  };
  await send("PUT", "/scenarios/rent-up/what-if", rentUp);
  await send("POST", `/plans/${P}/what-ifs`, { id: "big-raise", name: "Big raise" });
  await send("PUT", "/scenarios/big-raise/what-if", { scenarioId: "big-raise", salaryGrossAnnualCents: 15_000_000, salaryFromPeriod: addMonths(thisMonth, 2), changes: [], rows: [] });

  // A what-if whose runway ends inside the 24 months, so Drawable's reads show in the runway line.
  await send("POST", `/plans/${P}/what-ifs`, { id: "penthouse", name: "Penthouse" });
  await send("PUT", "/scenarios/penthouse/what-if", {
    scenarioId: "penthouse", salaryGrossAnnualCents: null, salaryFromPeriod: null,
    changes: [{ id: "penthouse-rent", position: 1, kind: "change", label: "Rent", planningCategory: "Rent", amountCents: 1_500_000, fromPeriod: addMonths(thisMonth, 1), untilPeriod: null, loan: null }],
    rows: [{ kind: "change", refId: "penthouse-rent", position: 1, on: true }],
  });

  return { server, origin, planId: P, today, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}
