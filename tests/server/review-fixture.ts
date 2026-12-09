// An invented household for skl review: three filed purchases that teach two merchants' usual
// category (one clearly, one split between two categories), and four purchases with no category.
// Shared by tests/server/review.test.ts and tests/cli/review.test.ts; each test file runs in its
// own temporary LOCALAPPDATA.
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NormalizedTxn } from "../../src/domain/types.js";

export const txn = (id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null, payee: string | null): NormalizedTxn => ({
  sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant: payee, payee, isTransfer: false, sourceUpdatedAt: null,
});

/** The rows with no category, as the fixture starts. Newest first: u4, u3, u2, u1. */
export const UNFILED = [
  txn("u1", "card", "2026-03-02", -1817, null, "Mixed Mart"),
  txn("u2", "card", "2026-03-09", -2243, null, "Noodle Bar Uptown"),
  txn("u3", "chk", "2026-03-14", -3391, null, "Noodle Bar Uptown"),
  txn("u4", "card", "2026-03-21", -5129, null, "Lantern Books"),
];

export async function openReviewFixture(prefix: string) {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), prefix));
  const { openRepo } = await import("../../server/db/openDb.js");
  const repo = openRepo();
  const account = (id: string, name: string, type: string) =>
    ({ id, name, type, institution: "Test Bank", currency: "USD", isOwned: true, includeInSpend: true, owner: "me" as const });
  repo.upsertAccounts([account("chk", "Everyday Checking", "checking"), account("card", "Everyday Card", "credit")]);
  for (const c of ["Dining", "Groceries", "Books", "Shopping"]) repo.setCategoryMapping(c, c);
  repo.upsertTransactions([
    txn("h1", "card", "2026-01-11", -2104, "Dining", "Noodle Bar Uptown"),
    txn("h2", "card", "2026-02-15", -1977, "Dining", "NOODLE BAR UPTOWN"),
    txn("h3", "chk", "2026-01-20", -4410, "Groceries", "Mixed Mart"),
    txn("h4", "chk", "2026-02-20", -1301, "Shopping", "Mixed Mart"),
    ...UNFILED,
  ]);
  return repo;
}

export async function startReviewServer(prefix: string): Promise<{ origin: string; repo: Awaited<ReturnType<typeof openReviewFixture>>; close: () => Promise<void> }> {
  const repo = await openReviewFixture(prefix);
  const { buildApp } = await import("../../server/app.js");
  let server!: Server;
  await new Promise<void>((resolve) => { server = buildApp().listen(0, "127.0.0.1", () => resolve()); });
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    repo,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
