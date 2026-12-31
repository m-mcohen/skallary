// Accounts, balances and the banks.
import type { Account } from "../../../src/domain/types.js";
import type { HistoryEntry } from "../../../src/domain/history.js";
import { accountLook, balancesLook } from "../looks.js";
import { differences, line, type Action, type ActionTable } from "./common.js";

/** One setting of one account, by the account's saved name. */
const onAccount = (said: (account: Account) => string): Action => ({
  look: (c) => accountLook(c.params.id),
  entries: (_c, _before, after: Account) => [line("account", `account:${after.id}`, after.name, said(after))],
});

const balanceAction: Action = {
  look: () => balancesLook(),
  entries: (_c, before: Record<string, number>, after: Record<string, number>) =>
    differences(before, after).map(({ key }) => {
      const name = accountLook(key)?.name ?? null;
      return line("account", `balance:${key}`, name, `Changed the balance of ${name ?? "an account"}`);
    }),
};

export const bankSyncLine = (): HistoryEntry => line("account", "bank-sync", null, "Bank sync");

const bankLine = (said: string) => line("account", "banks", null, said);

// No looks: these routes wait on the bank, and another change could land in between.
const banks: Record<string, Action> = {
  connect: { entries: (c) => (c.answer.alreadyConnected ? [] : [bankLine("Linked the banks")]) },
  reconnect: { entries: () => [bankLine("Reconnected the banks")] },
  disconnect: { entries: () => [bankLine("Disconnected the banks")] },
  sync: { entries: () => [bankSyncLine()] },
  "reset-backfill": { entries: () => [bankLine("Set the next bank sync to look further back")] },
};

export const accountRows: ActionTable = {
  "POST /accounts/:id/owner": onAccount((a) => `Changed whose account ${a.name} is`),
  "POST /accounts/:id/include": onAccount((a) => `Changed whether ${a.name} counts toward spending`),
  "POST /accounts/:id/type": onAccount((a) => `Changed the type of ${a.name}`),
  "POST /accounts/:id/drawable": onAccount((a) => `Changed whether ${a.name} counts as cash you can use`),
  "POST /accounts/:id/archived": onAccount((a) => `${a.archived ? "Archived" : "Unarchived"} the account ${a.name}`),
  "POST /accounts/:id/maaser-pot": onAccount((a) => `Changed whether ${a.name} is the charity pot account`),
  "POST /accounts/:id/savings-destination": onAccount((a) => `Changed what money put away in ${a.name} is for`),
  "POST /account-balances": balanceAction,
  // The older /simplefin paths are the same actions.
  ...Object.fromEntries(["/bank", "/simplefin"].flatMap((prefix) =>
    Object.entries(banks).map(([path, action]) => [`POST ${prefix}/${path}`, action]))),
  "POST /sample/bank": { entries: () => [bankLine("Loaded the sample bank")] },
};
