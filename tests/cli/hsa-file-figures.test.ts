// tests/cli/hsa-file-figures.test.ts
//
// The file-based `skl actuals rollup` prepares rows with the HSA input read from the database it
// is given, so a deposit into the HSA stops counting as income. A temp database; invented rows.
import { expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { NodeRepository } from "../../src/data/repo.node.js";
import { potsStore } from "../../src/data/pots.store.js";

function income(db: string, period: string): number {
  const out = execFileSync(process.execPath, ["--import", "tsx", "cli/finance.ts", "actuals", "rollup", "--db", db, "--json"], { encoding: "utf8" });
  return (JSON.parse(out) as { period: string; kind: string; amountCents: number }[])
    .filter((r) => r.period === period && r.kind === "income").reduce((s, r) => s + r.amountCents, 0);
}

test("a deposit into the HSA is not income in the file-based figures", () => {
  const dir = mkdtempSync(join(tmpdir(), "toy-hsa-cli-"));
  try {
    const db = join(dir, "t.db");
    const repo = new NodeRepository(db);
    repo.upsertAccounts([
      { id: "a", name: "Toy HSA", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
      { id: "chk", name: "Toy checking", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
    ]);
    repo.upsertTransactions([
      { sourceTransactionId: "dep", accountId: "a", date: "2026-02-01", amountCents: 15000, sourceCategory: "Paychecks", merchant: null, isTransfer: false, sourceUpdatedAt: null },
      { sourceTransactionId: "pay", accountId: "chk", date: "2026-02-15", amountCents: 300000, sourceCategory: "Paychecks", merchant: null, isTransfer: false, sourceUpdatedAt: null },
    ]);
    const store = potsStore(repo.connection());
    const pot = { id: "hsa", kind: "health", name: "HSA", startMonth: "2026-01", settings: { categories: ["Medical", "Dental"] } };
    store.savePotWithCurrentAccount({ ...pot, on: false }, "a", "2026-01-01T00:00:00Z");
    repo.connection().close();
    const off = income(db, "2026-02");

    const again = new NodeRepository(db);
    potsStore(again.connection()).savePot({ ...pot, on: true }, "2026-01-02T00:00:00Z");
    again.connection().close();
    const on = income(db, "2026-02");

    expect(off).toBe(315000);
    expect(on).toBe(off - 15000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
