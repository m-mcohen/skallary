# Adding a bank feed

A bank feed links to a bank service, imports its accounts and transactions, and reports the result. The server calls a `BankFeed` through `connectorService.ts`; routes and the rest of the app do not need to know how the bank service works. SimpleFIN Bridge is the only real feed. The sample bank is a separate, one-time loader at `/api/sample/bank`, not a feed.

## One linked feed

Only one feed is linked at a time. `server/feeds/registry.ts` selects SimpleFIN in normal use. Adding an implementation does not add a way for a household to choose it. Do not link a second feed alongside the existing one or overwrite its access details.

## The interface

`server/feeds/bankFeed.ts` defines the types. `FeedRepository` exposes only the repository methods a feed needs; `feedRepository()` supplies it from `openRepo()` without a cast. Keep that boundary narrow. `FeedDeps` supplies `fetchFn` and `now` so tests can control network responses and time.

| Member | Responsibility and limits |
| --- | --- |
| `id`, `name` | A stable identifier and a readable service name. Neither contains credentials. |
| `state(repo)` | Read whether access is linked, the last sync time, the earliest backfilled date, errors, and whether access was lost. Do not perform network calls or change data. |
| `link(repo, deps)` | Store access after a successful link. Return `alreadyLinked: true` when linked already, without claiming a single-use token again. Keep credentials out of requests from the interface, logs, and responses. |
| `relink(repo, deps)` | Replace lost access only after obtaining working replacement access. Keep accounts, transactions, and sync bookmarks. A failed claim must leave the old state untouched. |
| `unlink(repo)` | Clear access and bookmarks and remove the token file in a repository transaction. Keep imported accounts and transactions. A token deletion failure must roll back the state change. |
| `sync(repo, deps)` | Import usable accounts, balances, transactions, and holdings. Return `SyncSummary`. Never throw for one failed account: report its error and keep the successful imports. A valid set-aside transaction is data, never a sync error; the domain code decides how money is counted. Do not advance bookmarks when nothing was read or access is dead. |
| `autoSyncDue(repo, nowMs)` | Decide whether a launch-time sync is due, without fetching or writing. |
| `resetBackfill(repo, days, nowMs)` | Clear sync bookmarks so the next sync requests history again. A positive day count bounds that history. Do not fetch or remove transactions. |

`FeedState` returns `linked`, `lastSyncedAt`, `earliestBackfilled`, `lastErrors`, and `accessLost`. `FeedError` names the error code and message, with optional account and connection context. `SyncSummary` returns inserted and updated transaction counts, account and holding counts, errors, `needsReconnect`, connections in `signInNeeded`, skipped row count, and retired pending row count. Amounts stored by the repository are integer cents.

The connector service owns the connect, reconnect, and sync locks, the waiting order, and the snapshot after a sync. A feed must not add its own locks. In particular, a sync started during a reconnect waits and reads the replacement access; a disconnect waits for operations that could save access.

## SimpleFIN as an example

`server/feeds/simplefinFeed.ts` implements the interface. `server/services/simplefinService.ts` claims setup tokens and performs the import; its pure parsing and mapping helpers live in `src/domain/simplefin.ts`. `setupTokenPath()` remains exported from `connectorService.ts`. Existing installs still use the same token file and `simplefin_state` storage. No migration is required for this extraction.

## Trying a feed in tests

Set `LOCALAPPDATA` to a temporary folder before importing server modules. Build a pretend `BankFeed` in the test only, with invented values and injected network responses. Pass it to `useFeedForTests(feed)` and call the connector service or the HTTP routes. Always call `useFeedForTests(null)` in cleanup to restore SimpleFIN. Do not add the pretend feed to the production registry.

`tests/server/bank-feed.test.ts` shows the implementation and checks the waiting order and shared sync. `tests/server/bank-routes.test.ts` exercises both route names against temporary databases, including a stamped sample. Keep the existing SimpleFIN tests unchanged when adding a feed.

## Route names

Both `/api/bank` and `/api/simplefin` support `GET /status` and `POST /connect`, `/reconnect`, `/disconnect`, `/sync`, and `/reset-backfill`. The neutral status adds `feed: { id, name }`. The old status has exactly its original fields, and the old routes keep their status codes, bodies, and wording. Old shortcuts and existing interface calls continue to work. `skl sync` uses `/api/bank/sync`.

On a sample, connect, reconnect, disconnect, and sync are refused under both names. Status still answers. Reset-backfill retains its old behavior: it is unguarded, answers an HTML 500 error when unlinked, and answers `{ ok: true }` after resetting linked access's bookmarks. Disconnect requires `{ confirmed: true }`.

## What this does not cover

There is no screen for choosing between feeds and no storage for a second feed's state. A second real feed needs its own reviewed storage and selection design. This interface is an extension point for developers, not a plugin system.
