import type { NodeRepository } from "../../src/data/repo.node.js";

/** Exactly what a feed may touch. */
export type FeedRepository = Pick<NodeRepository,
  "getSimpleFinState" | "setSimpleFinState" | "inTransaction" | "upsertAccounts" | "setAccountBalance" |
  "upsertAccountBalances" | "upsertTransactions" | "getPendingTransactions" | "moveTransactionNote" |
  "moveMaaserMark" | "retireTransactions" | "replaceHoldings">;

export interface FeedError {
  code: string;
  message: string;
  accountId: string | null;
  connectionId: string | null;
  connectionName?: string | null;
}

export interface SyncSummary {
  inserted: number;
  updated: number;
  accounts: number;
  holdings: number;
  errors: FeedError[];
  needsReconnect: boolean;
  signInNeeded: string[];
  skipped: number;
  retiredPending: number;
}

export interface FeedState {
  linked: boolean;
  lastSyncedAt: string | null;
  earliestBackfilled: string | null;
  lastErrors: FeedError[];
  accessLost: boolean;
}

export interface FeedDeps { fetchFn: typeof fetch; now: () => number }

export interface BankFeed {
  readonly id: string;
  readonly name: string;
  state(repo: FeedRepository): FeedState;
  link(repo: FeedRepository, deps: FeedDeps): Promise<{ alreadyLinked: boolean }>;
  relink(repo: FeedRepository, deps: FeedDeps): Promise<void>;
  unlink(repo: FeedRepository): void;
  sync(repo: FeedRepository, deps: FeedDeps): Promise<SyncSummary>;
  autoSyncDue(repo: FeedRepository, nowMs: number): boolean;
  resetBackfill(repo: FeedRepository, days: number | undefined, nowMs: number): void;
}
