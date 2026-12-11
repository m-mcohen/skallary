// An app server with invented spending for the merchant and transaction routes: a partner's card
// that is not counted, an old card that is not counted, a correction that moves a row to another
// budget line, a transfer pair, one merchant rename and a gift paid from the charity pot.
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NormalizedTxn } from "../../src/domain/types.js";
import { INCLUDE_PARTNER_KEY } from "../../src/domain/household.js";

export interface MerchantsFixture { origin: string; close: () => Promise<void> }

const txn = (id: string, accountId: string, date: string, amountCents: number, sourceCategory: string | null, merchant: string): NormalizedTxn => ({
  sourceTransactionId: id, accountId, date, amountCents, sourceCategory, merchant, payee: merchant, isTransfer: false, sourceUpdatedAt: null,
});

export async function startMerchantsFixture(prefix: string): Promise<MerchantsFixture> {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), prefix));
  const { buildApp } = await import("../../server/app.js");
  const { openRepo } = await import("../../server/db/openDb.js");
  const settings = await import("../../server/services/settingsService.js");
  const repo = openRepo();
  const account = (id: string, name: string, type: string, includeInSpend = true) =>
    ({ id, name, type, institution: "Test Bank", currency: "USD", isOwned: true, includeInSpend, owner: "me" as const });
  repo.upsertAccounts([
    account("chk", "Everyday Checking", "checking"), account("card", "Everyday Card", "credit"),
    account("card-p", "Partner Card", "credit"), account("old", "Old Card", "credit", false),
    account("sav", "Rainy Day Savings", "savings"), account("pot", "Giving Account", "checking"),
  ]);
  repo.setAccountOwner("card-p", "partner");
  repo.setSetting(INCLUDE_PARTNER_KEY, "false");
  repo.setAccountMaaserPot("pot", true);
  settings.setCharityPotStored({ on: true, name: "Giving", kind: "percent", rateBps: 1000, fixedCents: null, fixedFrom: null, counts: { me: true, partner: true, joint: true } });
  repo.upsertTransactions([
    txn("g1", "chk", "2026-03-02", -7125, "Groceries", "Corner Grocer"),
    txn("g2", "card", "2026-03-09", -6480, "Groceries", "CORNER GROCER #12"),
    txn("g3", "chk", "2026-03-20", 1000, "Groceries", "Corner Grocer"),
    txn("p1", "chk", "2026-03-05", -18107, "Utilities", "City Power"),
    txn("d1", "chk", "2026-02-11", -4200, "Dining", "Noodle Bar"),
    txn("x1", "old", "2026-03-07", -9900, "Groceries", "Corner Grocer"),
    txn("pay", "chk", "2026-03-15", 500000, "Paychecks", "Employer"),
    txn("t1", "chk", "2026-03-25", -30000, null, "Move to savings"),
    txn("t2", "sav", "2026-03-25", 30000, null, "Move from checking"),
    txn("pp", "card-p", "2026-03-12", -4000, "Groceries", "Corner Grocer"),
    txn("c1", "chk", "2026-03-18", -2500, "Dining", "Noodle Bar"),
    txn("gift", "pot", "2026-03-22", -3600, null, "Food Bank"),
    txn("long", "chk", "2026-03-11", -2317, "Shopping", "The Extraordinarily Long Named Hardware And Garden Supply Company"),
  ]);
  repo.addTransactionAdjustment({ matchKind: "id", sourceTransactionId: "c1", action: "recategorize", toCategory: "Groceries", note: "test" });
  repo.upsertMerchantRename({ sourceName: "CORNER GROCER #12", displayName: "Corner Grocer", createdAt: "2026-03-30T12:00:00.000Z" });
  let server!: Server;
  await new Promise<void>((resolve) => { server = buildApp().listen(0, "127.0.0.1", () => resolve()); });
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
