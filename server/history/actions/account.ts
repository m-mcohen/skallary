// Accounts, balances and the banks.
import type { Account } from "../../../src/domain/types.js";
import type { HistoryEntry } from "../../../src/domain/history.js";
import type { SyncSummary } from "../../feeds/bankFeed.js";
import { accountLook, balancesLook, banksLinkedLook, shownAccountName } from "../looks.js";
import { differences, line, must, type Action, type ActionTable } from "./common.js";

/** One setting of one account. Only the field the route sets is compared: a save also stamps who typed it. */
const onAccount = (field: keyof Account, said: (name: string, account: Account) => string): Action => ({
  look: (c) => accountLook(c.params.id)?.[field] ?? null,
  entries: (c) => {
    const account = must(accountLook(c.params.id));
    const name = shownAccountName(account.name);
    return [line("account", `account:${account.id}`, name, said(name, account))];
  },
});

const balanceAction: Action = {
  look: () => balancesLook(),
  entries: (_c, before: Record<string, number>, after: Record<string, number>) =>
    differences(before, after).map(({ key }) => {
      const account = accountLook(key);
      const name = account ? shownAccountName(account.name) : null;
      return line("account", `balance:${key}`, name, `Changed the balance of ${name ?? "an account"}`);
    }),
};

/** A bank that refuses still answers with a summary: no account and an error. */
export const bankSyncLine = (summary?: Partial<SyncSummary>): HistoryEntry =>
  line("account", "bank-sync", null,
    summary?.accounts === 0 && summary.errors?.length ? "Tried a bank sync, but the bank sent nothing" : "Bank sync");

const bankLine = (said: string) => line("account", "banks", null, said);

// These routes wait on the bank, so another change could land between two looks: only disconnecting has one,
// of whether a bank is linked at all.
const banks: Record<string, Action> = {
  connect: { entries: (c) => (c.answer.alreadyConnected ? [] : [bankLine("Linked the banks")]) },
  reconnect: { entries: () => [bankLine("Reconnected the banks")] },
  disconnect: { look: () => banksLinkedLook(), entries: () => [bankLine("Disconnected the banks")] },
  sync: { entries: (c) => [bankSyncLine(c.answer.summary)] },
  "reset-backfill": { entries: () => [bankLine("Set the next bank sync to look further back")] },
};

export const accountRows: ActionTable = {
  "POST /accounts/:id/owner": onAccount("owner", (name) => `Changed whose account ${name} is`),
  "POST /accounts/:id/include": onAccount("includeInSpend", (name) => `Changed whether ${name} counts toward spending`),
  "POST /accounts/:id/type": onAccount("type", (name) => `Changed the type of ${name}`),
  "POST /accounts/:id/drawable": onAccount("drawable", (name) => `Changed whether ${name} counts as cash you can use`),
  "POST /accounts/:id/archived": onAccount("archived", (name, a) => `${a.archived ? "Archived" : "Unarchived"} the account ${name}`),
  // Making one account the pot account takes it from any other, so the one line says which has it now.
  "POST /accounts/:id/maaser-pot": onAccount("maaserPot", (name, a) =>
    (a.maaserPot ? `Made ${name} the charity pot account` : `Stopped using ${name} as the charity pot account`)),
  "POST /accounts/:id/savings-destination": onAccount("savingsDestination", (name) => `Changed what money put away in ${name} is for`),
  "POST /account-balances": balanceAction,
  // The older /simplefin paths are the same actions.
  ...Object.fromEntries(["/bank", "/simplefin"].flatMap((prefix) =>
    Object.entries(banks).map(([path, action]) => [`POST ${prefix}/${path}`, action]))),
  "POST /sample/bank": { entries: () => [bankLine("Loaded the sample bank")] },
};
