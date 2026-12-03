import { expect, test } from "vitest";
import Database from "better-sqlite3";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { NodeRepository } from "../../src/data/repo.node.js";

// Windows note: `npx` resolves to npx.cmd, which execFileSync (without shell:true)
// cannot exec directly (ENOENT). Invoke node directly with the tsx loader instead —
// this still runs the real CLI in a separate child process end-to-end.
const txn = (date: string, merchant: string, category: string | null, account: string, amountCents: number) => ({
  sourceTransactionId: `t-${date}-${merchant}-${amountCents}`, accountId: account, date, amountCents,
  sourceCategory: category, merchant, isTransfer: false, sourceUpdatedAt: null,
});
/** Puts transactions straight into the database file; the CLI has no import command. */
function store(db: string, rows: ReturnType<typeof txn>[]) {
  const repo = new NodeRepository(db);
  repo.upsertTransactions(rows);
  repo.connection().close();
}
const run = (db: string, ...args: string[]) =>
  execFileSync(process.execPath, ["--import", "tsx", "cli/finance.ts", ...args, "--db", db], { encoding: "utf8" });

test("create plan and set budget in the file; forecast and runway read the open app, never a file", () => {
  const dir = mkdtempSync(join(tmpdir(), "finp-"));
  const db = join(dir, "t.db");
  run(db, "plan", "create", "2027", "2027 Base", "2027-01-01", "2027-12-31");
  run(db, "budget", "set", "2027", "Dining Out", "700");
  expect(JSON.parse(run(db, "plan", "list", "--json")).map((p: any) => p.id)).toEqual(["2027"]);
  // The Forecast screen's figures come from the running app (tests/server/forecast-screen-match.test.tsx);
  // a database file is refused before anything is sent anywhere.
  for (const verb of ["forecast", "runway"]) {
    let stderr = "";
    try {
      run(db, verb, "2027", "--json");
    } catch (e) {
      stderr = String((e as { stderr?: string }).stderr);
    }
    expect(stderr).toContain(`skl ${verb} reads the open app, as the Forecast screen does, not a database file.`);
  }
});

test("actuals rollup runs the transfer matcher first, so a payback out of the pot account is not a gift", () => {
  const dir = mkdtempSync(join(tmpdir(), "finp-"));
  const db = join(dir, "t.db");
  // Two legs of one move between the pot account and checking, three days apart: the matcher pairs them.
  store(db, [
    txn("2027-01-15", "Transfer", null, "Giving Savings", -10000),
    txn("2027-01-16", "Transfer", null, "Checking", 10000),
    txn("2027-01-20", "Local Charity", "Charity", "Checking", -5000),
  ]);
  const raw = new Database(db);
  const add = raw.prepare("INSERT INTO accounts (id, name, type, institution, currency, is_owned, include_in_spend, type_source, maaser_pot) VALUES (?, ?, 'depository', NULL, 'USD', 1, 1, 'feed', ?)");
  add.run("Giving Savings", "Giving Savings", 1);
  add.run("Checking", "Checking", 0);
  raw.close();
  const rows = JSON.parse(run(db, "actuals", "rollup", "--json"));
  const charity = rows.find((r: any) => r.planningCategory === "Charity");
  expect(charity.amountCents).toBe(5000);
});
