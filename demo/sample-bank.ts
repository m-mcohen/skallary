// demo/sample-bank.ts
//
// The sample household's bank data: its accounts (with owners, savings and charity-pot
// flags), two years of transactions recorded as an import, a mapping of each bank category to
// itself, and a balance reading at each month's end (this month's on the day the sample runs
// through). The filled sample build and the walk-through's "Use the sample bank" button both load
// it through this one function.
//
// All or nothing: everything is written inside one database transaction, so a failure part-way
// leaves no accounts and no transactions behind. A database that already has any account is
// refused, so pressing the button twice never loads the year twice.
//
// The rows are recorded as a "csv" import, as the builder always has. The Accounts screen does
// not read the import kind, and "simplefin" would feed the bank sync's pending-charge matching,
// so the sample keeps the plain import kind.
import type { FinanceRepository } from "../server/repositories/financeRepository.js";
import type { DemoHousehold } from "./household.js";

/** Thrown when the database already holds accounts, so the sample bank is not loaded again. */
export class SampleBankAlreadyLoaded extends Error {
  constructor() {
    super("The sample bank is already loaded.");
    this.name = "SampleBankAlreadyLoaded";
  }
}

const lastDayOf = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/** Loads the household's accounts, transactions, category mappings and month-end balances. */
export function loadSampleBank(repo: FinanceRepository, demo: DemoHousehold): { accounts: number; transactions: number } {
  return repo.inTransaction(() => {
    if (repo.getAccounts().length > 0) throw new SampleBankAlreadyLoaded();

    // Accounts, then the flags upsertAccounts leaves alone.
    repo.upsertAccounts(demo.accounts.map((a) => a.account));
    for (const { account: a } of demo.accounts) {
      repo.setAccountOwner(a.id, a.owner);
      if (a.savingsDestination) repo.setAccountSavingsDestination(a.id, a.savingsDestination);
      if (a.maaserPot) repo.setAccountMaaserPot(a.id, true);
    }

    // Transactions, recorded as an import, and a mapping of each category to itself.
    repo.upsertTransactions(demo.transactions, "csv");
    const mapped = repo.getCategoryMappings();
    for (const c of new Set(demo.transactions.map((t) => t.sourceCategory ?? "Uncategorized"))) {
      if (mapped[c] === undefined) repo.setCategoryMapping(c, c);
    }

    // A balance reading at each month's end, built from the opening balances and the rows.
    const running = new Map(demo.accounts.map((a) => [a.account.id, a.openingBalanceCents]));
    const months = [...new Set(demo.transactions.map((t) => t.date.slice(0, 7)))].sort();
    for (const ym of months) {
      for (const t of demo.transactions) if (t.date.slice(0, 7) === ym) running.set(t.accountId, (running.get(t.accountId) ?? 0) + t.amountCents);
      // A month's balance is read at its last day; the month in progress is read on the day the sample runs through.
      const asOf = demo.through !== undefined && demo.through < lastDayOf(ym) ? demo.through : lastDayOf(ym);
      repo.upsertAccountBalances([...running].map(([accountId, balanceCents]) => ({ accountId, balanceCents, asOf })), asOf);
    }

    return { accounts: demo.accounts.length, transactions: demo.transactions.length };
  });
}
