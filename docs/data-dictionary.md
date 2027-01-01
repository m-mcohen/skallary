# Skallary data dictionary

This document describes every table and column in Skallary's database, what each one means, and how the app turns them into the figures on its screens. It is written for people reading the code and for AI tools (such as Claude Code or Codex) helping someone with their budget.

The database is one SQLite file, `finance.db`, in the app's data folder. Its structure comes from the numbered files in `migrations/`, applied in order by `src/data/migrate.node.ts`. All code reads and writes it through `src/data/repo.node.ts` (and `src/data/yearly-costs.store.ts` for yearly bills, raises and holidays). The test `tests/docs/data-dictionary.test.ts` fails if a table or column is missing from this document, or if one listed here no longer exists.

Every example value here is invented.

For a picture of how the tables link to each other, see the [entity relationship diagram](erd.md).

## Contents

1. [The rule for AI tools](#the-rule-for-ai-tools)
2. [Conventions](#conventions)
3. [Easy to get wrong](#easy-to-get-wrong)
4. [How the figures are derived](#how-the-figures-are-derived)
5. [Tables](#tables)
6. [Settings keys](#settings-keys)
7. [Unclear and unused items](#unclear-and-unused-items)

## The rule for AI tools

Get figures through `skl`, not by querying tables. Run `skl help` for the command list. `skl spending` gives each spending line's spent, budget, difference and last year for the year so far, the same figures as the Budget screen's Year tab; `skl spending "<line>"` shows one line month by month. `--year YYYY` picks another year, and `--plan "<name>"` picks the budget year when two start in the same year.

`skl forecast` and `skl runway` give the Forecast screen's figures. They read `GET /api/forecast`, which runs `forecastView` (`src/domain/forecast-view.ts`), the same code the screen (`src/ui/RunwayOverview.tsx`) runs: `cashForecast` over 24 months from next month, with the salary settings, the budget's income lines, dated changes, big months, yearly bills and raises. `--what-if "<name>"` counts one what-if of the current budget year, as picking it in the top bar does. Without it, no what-if is counted, as on Real numbers.

`skl what-if check "<name>"` reads `GET /api/what-if-check`, which runs the What if screen's `whatIfView` (`src/domain/what-if-view.ts`): the verdict, the salary needed (with take-home), the ladder's steps, the rows with their switches, and the runway line. It changes nothing and does not turn the what-if on. An unknown name is refused with the closest names.

When a command reads the sample, its first line is "Sample data (invented), not your own." With `--json`, the sample's answer is wrapped as `{ "sampleData": "...", "result": ... }`, so it stays valid JSON. Real data gets nothing extra.

A plain SQL total gets spending, budgets and transfers wrong, for the reasons in [Easy to get wrong](#easy-to-get-wrong). Never write to the database directly: change things through `skl` or the app's screens, as [AGENTS.md](../AGENTS.md) says. Use this document to understand what the app stores, not to compute from it.

## Conventions

### Money

- **Every amount is a whole number of cents** in an INTEGER column. 1234 means $12.34. Money columns end in `_cents`, with one exception: `yearly_bill_shares.cents`.
- **Transaction amounts are signed from the account's point of view**: negative is money out (a purchase, a payment), positive is money in (pay, a refund). Rule and adjustment amounts that match transactions use the same sign.
- **Balances** keep the sign the bank sent. For cards and loans the app always subtracts the size of the balance, whatever its sign.
- **Budget amounts, goal amounts, wish-list costs, yearly bill amounts and raises are positive.** A budget line holds a positive amount whether it is a cost or income. Whether a line is income is decided by its name (see [planning category](#budget-line-names)), never by the sign.
- The few signed planning columns say so in their own row (for example `scenario_expense_deltas.delta_cents`).

### Dates and times

- **Date**: text `YYYY-MM-DD`, for example `2026-03-15`.
- **Month**: text `YYYY-MM`, for example `2026-03`. Columns named `month`, `from_month`, `*_period` hold months.
- **Month of the year**: text `MM`, for example `"04"`. Yearly bills keep a JSON list of these, such as `["04","10"]`.
- **Timestamp**: an ISO 8601 date and time in UTC from the app's code, for example `2026-03-15T14:03:00.000Z`. The one exception is `categorization_rules.created_at`, which SQLite fills as `2026-03-15 14:03:00` (UTC).
- **Yes/no** columns are INTEGER 0 or 1.

### Budget line names

A **planning category** is the name of a budget line, such as `Groceries` or `Rent`. There is no table of lines: the name is plain text, and every table with a `planning_category` column refers to a line by that name. The names come from `category_mappings` (each bank category rolls up into one), from the starter set (`STANDARD_CATEGORIES` in `src/domain/starter-set.ts`), and from names typed into the category picker. A few names have fixed meanings that the app's figures read: `Paychecks`, `Charity`, `Investing`, `Retirement`, `Interest` and `Dividends` (`src/domain/starter-set.ts`). A line is income when its name is one of the income names or contains the word "income" (`classify` in `src/domain/dedup.ts`).

A **budget year** is a row in `plans`. The app makes plans with id `plan-YYYY`, named `YYYY`, running January 1 to December 31.

### Links between tables

- **Real foreign keys** (declared with `REFERENCES`): `account_balances`, `account_balance_readings` and `goal_account_links` to `accounts`; every `plan_id` column to `plans`; every `scenario_*` and `what_if_*` table to `scenarios`; `goal_account_links` to `goals`; `holidays` to `holiday_calendars`; and the three `yearly_bill_*` tables to `yearly_bills`. Most say `ON DELETE CASCADE`; the `yearly_bill_*` links to `yearly_bills` do not.
- **Soft references** are matched by value in code with no foreign key. The main ones: `transactions.account_id` to `accounts.id`; every `source_transaction_id` outside `transactions` to `transactions`; every `planning_category` to the line name; `budget_changes.goal_id` and `what_if_rows.ref_id` to goals and changes; `payee_key` columns to a merchant key. A soft reference can point at something that no longer exists.
- **Unclear: whether cascading deletes run.** Two comments in `src/data/repo.node.ts` disagree. One (near `deleteGoal`) says better-sqlite3 turns foreign keys on by default, so `ON DELETE CASCADE` works. The other (near `deleteScenario`) says the app never turns them on, so cascades do nothing. No code sets `PRAGMA foreign_keys`. A new better-sqlite3 connection in this repository reports `foreign_keys = 1`, which supports the first comment. The repository deletes child rows itself in both places, so the app's behavior does not depend on it.

### Merchant key

A **merchant key** is the payee (or, when there is none, the merchant) lower-cased and trimmed (`ruleKeyFor` in `src/domain/rules.ts`). Rules, recurring choices and yearly bills match charges by it.

### Review numbers

The numbers `skl review` prints, and the batch word beside them, are temporary references to one list, not transaction ids or database keys. Nothing about them is stored in the database: the running app keeps each list in memory for 30 minutes (at most 100 lists) and forgets them when it restarts. Each number is tied to the transaction id and to the date, account, amount and merchant that were shown, so `skl review file` refuses, filing nothing, when any chosen row has changed, gone or been filed since. Use `source_transaction_id` (`sourceTransactionId` in `--json`) to name a transaction anywhere else.

## Easy to get wrong

1. **Budget amounts are stored gross.** `budget_lines.amount_cents`, and `budget_changes.amount_cents` on rows with reason `changed`, include the line's yearly bill shares (`yearly_bill_shares.cents` for that plan and line). The app adds the shares when it writes (`setBudgetLine` in `src/data/repo.node.ts`) and subtracts them when it reads (`applyYearlyShares` and `applyYearlySharesToChanges` in `src/domain/budget-changes.ts`). A raw query over-states every line with a yearly bill. In `change_log`, only `budget_line` rows (written by `setBudgetLine`) have the shares taken out. `budget_change` rows log the gross amount, shares included, both for a new dated change and for the changes it replaced or cleared (`changeLineFrom` and `dropChanged` in `src/data/repo.node.ts`, called from `server/services/budgetChangeService.ts`).
2. **Transfers are matched when the data is read.** The `is_transfer` column only holds what the feed said, and the bank feed (SimpleFIN) always sends 0. The app finds transfers every time it reads: pairs of equal and opposite amounts on two accounts within 3 days, rules and corrections with the transfer action, and the `Credit Card Payment` line. None of that is written back.
3. **Categories are applied when the data is read.** `transactions.source_category` is what the feed sent, and is empty for every SimpleFIN row. Rules, corrections and category mappings give rows their budget line at read time.
4. **Pending rows count.** A transaction still marked `pending = 1` counts in spending and income. When it settles under a new id, the sync marks the old row `is_deleted = 1`.
5. **Archived accounts' transactions still count.** Archiving an account stops its balance counting; its transactions still count toward spending and income.
6. **Not every account counts.** An account switched off (`include_in_spend = 0`), or a partner's own account while the include-partner setting is off, is left out of spending, income and Drawable. Rows on a savings destination account, and rows on the charity pot's account, follow their own rules.
7. **Deleted rows are still in the table.** Every read skips `transactions.is_deleted = 1`.
8. **Spending is shown positive.** Purchases are negative in `transactions`; totals flip them so spending reads as a positive number, and a refund lowers it.
9. **Get figures from `skl`, not SQL.** Each point above is handled by the domain code that `skl` and the screens share.

## How the figures are derived

These are not columns, but they decide every figure. Each points to the function that computes it.

### Spending and income

`prepareTransactions` in `src/domain/pipeline.ts` runs four steps on the rows from `getTransactions` (which already leaves out `is_deleted = 1`):

1. **Rules** (`applyRules`, `src/domain/rules.ts`). Rules are tried in order of `priority`, then `id`; the first match wins. `categorize` fills a category only on a row that has none. `transfer` marks the row a transfer. `exclude` drops it. Money out on a card is a purchase, so `sortFeedRows` first drops a feed's transfer or `Credit Card Payment` label from it, and passes over a `categorize` rule into that line. Such a row takes its next matching rule or waits in the review list. A `transfer` rule or a correction still applies.
2. **Transfer matching** (`matchTransfers`, `src/domain/transfers.ts`). An outflow pairs with an inflow of exactly the opposite amount on another account within 3 days (`TRANSFER_WINDOW_DAYS`), nearest date first, each inflow claimed once. Money out on a card never pairs. It only adds transfer marks.
3. **Saving** (`classifySavings`, `src/domain/savings.ts`). Rows inside an account with a `savings_destination` count nowhere. A transfer whose other side is in such an account counts as saving. Equal and opposite amounts on the same account and day cancel out (a "wash"), except that rows already marked as transfers are never washed, and when exactly one of the pair is investment income (interest or dividends), that one is kept and only the other is dropped.
4. **Corrections** (`applyAdjustments`, `src/domain/adjustments.ts`), from `transaction_adjustments`. A correction matches one row by its transaction id (`match_kind = 'id'`), or every row with a given incoming category and, if set, a given amount (`match_kind = 'category_amount'`). A `category_amount` correction with no amount affects every row in that incoming category. When several match a row, exclude beats recategorize, which beats transfer.

Then `classify` (`src/domain/dedup.ts`) gives each row its line, `category_mappings[source_category]` or the category itself (an empty category is `Uncategorized`), and its kind: transfer, saving, investment income (interest, dividends, capital gains), income, or expense. `rollupMonthly` (`src/domain/rollups.ts`) totals by month, line and kind, leaving out transfers and accounts that are not counted (`src/domain/scope.ts`, `src/domain/account-filter.ts`). Expense and saving totals are flipped to positive. The Budget screen's Spent figure is `sumRollups` in `src/domain/budget-month.ts`; the 3- and 12-month averages leave out payments matched to yearly bills.

`merchant_renames` change the name shown, and never change how an ordinary transaction is categorized. They do feed yearly-bill matching: a bill's payee and each charge are compared by their shown names (`src/domain/yearly-costs.ts`). So a rename can change which payments match a bill, the month the bill lands in the budget, and which transactions the spending averages leave out (`sumsForAverages` in `src/domain/budget-month.ts`).

### Which accounts count

The effective "counted" switch is `include_in_spend` and, for an account whose owner is `partner`, the setting `include_partner_accounts` (`withEffectiveInclude` in `src/domain/account-filter.ts`). The server applies it in `GET /api/accounts`; `skl` applies it too.

- **Net worth** (`netWorthCents`, `src/domain/networth.ts`): every account that is not archived, with partner accounts only while that setting is on. Card and loan balances subtract.
- **Drawable** (`drawableLiquidCents`, `src/domain/runway.ts`): counted, not archived, has a type, and either a card (always subtracts), or `drawable = 1`, or `drawable` is empty and the type is a non-retirement asset (`defaultDrawableFor`).
- **Balances** come from `account_balances`, not `accounts.balance_cents`.

### The charity pot

The charity pot is money set aside for giving (the code also calls it maaser, a tithe). Its settings are the `charity_pot`, `salary_maaser_rate_bps` and `maaser_floor_cents` keys, combined by `composeCharityPot` in `src/domain/charity-pot.ts`. The account marked `accounts.maaser_pot = 1` holds it. `potRowKind` in `src/domain/maaser-pot.ts` sorts that account's rows: money moved in from another account is set aside, other money in is pay, money moved out to your own account is a payback, and any other money out is a gift. `maaserLedger` totals owed, given, set aside and paid back for the budget year. A gift paid straight from the pot counts as Charity spending; other rows on the pot account count as neither spending nor income. `maaser_marks` take a gift out of the ledger, or count only part of an income row. The Charity line's budget for a month is the larger of its own amount and the pot's month (`lineBudget` in `src/domain/budget-income.ts`).

### A budget line's amount for a month

`resolveMonthlyPlan` in `src/domain/budget.ts` and `lineBudget` in `src/domain/budget-income.ts`:

1. Start with the line's every-month amount (`budget_lines` with `period = ''`), less its yearly bill shares.
2. The latest `budget_changes` row with reason `changed` on or before the month replaces it (`expandChanges` in `src/domain/budget-changes.ts`). Rows with reason `goal` on or before the month add to it.
3. A one-month `budget_lines` row (`period = 'YYYY-MM'`) replaces it for that month.
4. On a spending line, big months add: `budget_big_months` for that month, plus the months yearly bills and raises place (`projectYearlyCosts` and `raiseMonths` in `src/domain/yearly-costs.ts`).
5. `Paychecks` takes its budget from Settings, Salary, not from `budget_lines`. `Charity` follows the charity pot as above.

### Recurring charges

`detectRecurring` in `src/domain/recurring.ts` groups money going out (not transfers) by merchant key and account, and finds a series when there are at least 3 charges at a steady gap and amount. `recurring_choices` then force a series or hide one.

### Income, burn and runway

- **Planned income** in the Forecast is the salary from the settings (`monthIncome` in `src/domain/cash-forecast.ts`, with `src/domain/salary.ts` and `src/domain/paycheck.ts`) plus the budget amount of every line classed as income (`cashForecast`). It never comes from transactions.
- **Burn**, average monthly spending, is `trailingMonthlyBurnCents` in `src/domain/burn.ts`: expense totals over the complete months before this one, divided by the number of months.
- **Runway** is `computeRunway` in `src/domain/runway.ts`: start from Drawable and add each future month's net from the forecast, for 24 months, until the balance reaches zero.

## Tables

There are 46 tables. Each one says what it holds, its key, how it links to other tables, what writes it and what reads it, then lists every column. "Unclear:" marks a meaning the code does not settle.

### `_migrations`

Which migration files have been applied. `applyMigrations` in `src/data/migrate.node.ts` creates it and adds a row each time it runs a file. It runs whenever the server or a `skl` file command opens the database. A database that matches `0000_start.sql` but has no record gets that file recorded without running it.

- **Key**: `name`.
- **Links**: none.
- **Read by**: `checkDatabaseVersion`, which refuses an older database, and `scripts/backup-db.py`.

| Column | Type | Meaning |
| --- | --- | --- |
| `name` | TEXT, key | The migration's file name, such as `0200_yearly_costs.sql`. |
| `applied_at` | TEXT | Timestamp when it was applied. |

### `account_balance_readings`

A history of balances: one reading per account per day. It draws the net worth line on Accounts.

- **Key**: `account_id` and `recorded_on`.
- **Links**: `account_id` is a foreign key to `accounts.id`, cascading.
- **Written by**: `upsertAccountBalances`, together with `account_balances`, during a bank sync (Sync, `skl sync`, or the sync on opening) and when the sample bank loads. A second reading on the same day replaces the first.
- **Read by**: `listBalanceReadings`, for Accounts (`netWorthByDay` in `src/domain/networth.ts`).

| Column | Type | Meaning |
| --- | --- | --- |
| `account_id` | TEXT | The account. |
| `recorded_on` | TEXT | Date the reading was taken: the computer's local date at the sync, or the month's last day for the sample. |
| `balance_cents` | INTEGER | The balance in cents, in the bank's sign. |
| `as_of` | TEXT | The date the bank gave for the balance, `YYYY-MM-DD`. |

### `account_balances`

The current balance of each account. Drawable, net worth, goals and the Forecast read it.

- **Key**: `account_id`.
- **Links**: foreign key to `accounts.id`, cascading; one row per account.
- **Written by**: `upsertAccountBalances`, during a bank sync and when the sample bank loads. A route `POST /api/account-balances` also writes it, but no screen or command calls it.
- **Read by**: `getAccountBalances` (`GET /api/account-balances`): Accounts, Dashboard, Goals, What if, Forecast, the top bar, snapshots, and `skl accounts`, `skl goal list`, `skl runway`.

| Column | Type | Meaning |
| --- | --- | --- |
| `account_id` | TEXT, key | The account. |
| `balance_cents` | INTEGER | The balance in cents, in the bank's sign. Card and loan balances are subtracted by size wherever they are added up. |
| `as_of` | TEXT | The date the balance is for, `YYYY-MM-DD` (the bank's date, or the month's last day for the sample). |

### `accounts`

One row per bank account, card, loan or investment account, with the switches that decide how it counts.

- **Key**: `id`. Bank-feed ids look like `simplefin:<connection>:<account>`; the sample and older imports use other forms.
- **Links**: `account_balances`, `account_balance_readings` and `goal_account_links` point here with foreign keys. `transactions`, `holdings`, `categorization_rules`, `recurring_choices`, `yearly_bills`, `expected_charges` and `categorization_log.recurring_account_id` point here softly.
- **Written by**: the bank sync (`upsertAccounts` and `setAccountBalance` in `server/services/simplefinService.ts`), which refreshes the name, bank and type but never the user's switches. The sample bank loader. The switches on **Settings, Accounts** (also shown in the interview's Accounts step), the type on **Settings, Bank connection**, `skl account include|exclude <accountId>` (file) and `skl pot account "<name part>"`.
- **Read by**: almost every screen through `GET /api/accounts` (switches made effective) or `GET /api/accounts/manage` (stored values); `skl accounts`, `skl account list`, `skl goal list` and `skl runway`.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The account's id. |
| `name` | TEXT | The account's name from the bank, refreshed each sync. |
| `type` | TEXT | Kind of account. Set by hand to one of `depository`, `credit`, `brokerage`, `retirement`, `loan` (`ACCOUNT_TYPES` in `server/services/connectorService.ts`). Older imports may hold other words, which the code reads by the words they contain (`src/domain/runway.ts`). Empty means not typed yet: the bank feed never sends a type, and an untyped account never counts toward Drawable. |
| `institution` | TEXT | The bank's name from the feed. Used to group accounts when a bank needs attention. Empty when unknown. |
| `currency` | TEXT | Currency code from the feed, default `USD`. Unclear: stored, but no calculation reads it. |
| `is_owned` | INTEGER 0/1 | Default 1; the bank sync always writes 1. Unclear: read into the app's account record, but no calculation uses it. |
| `include_in_spend` | INTEGER 0/1 | **Counted**. 1: the account's transactions count in spending and income, and its balance may count toward Drawable. 0: left out of both. Calculations also treat it as 0 for a partner's account while `include_partner_accounts` is `false`. |
| `owner` | TEXT | Whose account it is: `me`, `partner` or `joint`. Default `me`. NULL reads as `me`; an empty string or any other text reads as `partner` (`toOwnerSlot` in `src/domain/household.ts`). |
| `type_source` | TEXT | Who set `type`: `feed` (an import that sends types; the default), `user` (set by hand; a sync never changes it again) or `guess`. Unclear: no current code writes `guess`. |
| `conn_id` | TEXT | Unclear: no app code writes it (the bank connection is part of `id` instead); only the private publish check reads it. Probably empty everywhere. |
| `balance_cents` | INTEGER | The latest balance the bank feed sent, in cents. Empty until a SimpleFIN sync (the sample never fills it). The charity pot, the goal account picker and `skl accounts` read it; Drawable and net worth read `account_balances` instead. |
| `available_balance_cents` | INTEGER | The feed's available balance, or its balance when none is sent. Unclear: written by the sync, read by nothing. |
| `balance_date` | TEXT | The date of the feed's balance, `YYYY-MM-DD`. Used to tell when a bank has stopped sending data. Empty until a SimpleFIN sync. |
| `drawable` | INTEGER 0/1 | **Drawable**: whether the balance counts as cash you can use. Empty means never chosen, so the default applies (a non-retirement asset counts). Ignored for cards, which always subtract, and for accounts that are archived, untyped or not counted. |
| `archived` | INTEGER 0/1 | **Archive**: 1 marks a superseded record. Its balance stops counting toward Drawable, net worth and goals; its transactions still count. |
| `savings_destination` | TEXT | **Money put away**: `Investing` or `Retirement` (`SAVING_CATEGORIES` in `src/domain/savings.ts`). Money moved into the account counts as saving; rows inside it count nowhere. Empty for an ordinary account. |
| `maaser_pot` | INTEGER 0/1 | 1 marks the account that holds the charity pot. Only one live account can have it; an archived one may keep it for its history. Read as 0 while the charity pot is off. |

### `app_settings`

The app's own settings as key and value pairs. Every key is listed in [Settings keys](#settings-keys).

- **Key**: `key`.
- **Links**: none.
- **Written and read by**: `getSetting` and `setSetting` in `src/data/repo.node.ts`, through the settings routes in `server/api/settingsRoutes.ts` and `server/api/routes.ts`. No key is ever deleted; clearing one writes an empty string, which most readers treat as missing.

| Column | Type | Meaning |
| --- | --- | --- |
| `key` | TEXT, key | The setting's name. |
| `value` | TEXT | The setting's value as text: a word, a number, `true`/`false`, or JSON. |

### `budget_big_months`

A one-off extra amount on a spending line in one month, such as a trip, without raising the line's usual amount.

- **Key**: `id`.
- **Links**: `plan_id` is a foreign key to `plans`, cascading; `planning_category` names the line.
- **Written by**: **Add a big month** in a line's panel on **Budget, Month** (`budgetChangeService` add, update and delete). Past months are locked. Each change adds a `change_log` row. No `skl` command.
- **Read by**: `lineBudget` (`src/domain/budget-income.ts`), which also adds the big months that yearly bills and raises place. Those are worked out on the fly and never stored.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `plan_id` | TEXT | The budget year. |
| `planning_category` | TEXT | The spending line. |
| `month` | TEXT | The month, `YYYY-MM`, inside the plan. |
| `label` | TEXT | What it is for, such as `Summer trip`. Required. |
| `amount_cents` | INTEGER | The extra amount in cents, zero or more. |
| `created_at` | TEXT | Timestamp when it was added. |

### `budget_changes`

Dated changes to a budget line ("from this month on, 450 a month") and goal costs that started.

- **Key**: `id`. Only one `changed` row per plan, line and month (index `budget_changes_changed`); only one `goal` row per plan and goal (index `budget_changes_goal`).
- **Links**: `plan_id` is a foreign key to `plans`, cascading; `planning_category` names the line; `goal_id` points softly at `goals.id`.
- **Written by**: **Change budget** with "from a month on" in a line's panel, and `skl budget change "<line>" <dollars> --from YYYY-MM` (`changeLineFrom`). **Change budget** for every month of the year and **Go back to suggested** delete the line's `changed` rows. **Start this cost** or **Mark complete** on a goal adds a `goal` row (`addGoalChange`). Each change adds a `change_log` row.
- **Read by**: `expandChanges` (`src/domain/budget-changes.ts`), which turns them into one-month amounts up to 36 months past the plan's end.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `plan_id` | TEXT | The budget year. |
| `planning_category` | TEXT | The line. |
| `from_month` | TEXT | First month the change applies, `YYYY-MM`. |
| `amount_cents` | INTEGER | For `changed`: the line's full monthly amount from that month, stored gross (including yearly bill shares). For `goal`: an amount added on top, the goal's ongoing monthly cost. |
| `reason` | TEXT | `changed` (the line was changed from a month) or `goal` (a goal's cost started). |
| `goal_id` | TEXT | The goal, on `goal` rows. Empty on `changed` rows. A `goal` row is never deleted, even when its goal is, so it can point at a goal that no longer exists. |
| `created_at` | TEXT | Timestamp when it was saved. |

### `budget_lines`

The budget: one amount per line per year, and any one-month amounts.

- **Key**: `id`. One row per plan, line and period.
- **Links**: `plan_id` is a foreign key to `plans`, cascading; `planning_category` names the line.
- **Written by**: `setBudgetLine`, which also adds a `change_log` row. It is triggered by **Set up budget** (its button reads **Apply 3 changes**, **Apply 1 change**, or **Keep as is** with nothing ticked), **Change budget** for every month of the year, **Go back to suggested**, **Start next year's budget**, the interview's **Make this year's budget**, a goal's new line, `skl budget change "<line>" <dollars>` without `--from`, and `skl budget set <planId> <category> <dollars> [--period YYYY-MM]` (file).
- **Read by**: `getBudgetLines` (yearly shares taken out) and `GET /api/plans/:id/budget-lines`, which adds the one-month amounts from `budget_changes` (never stored). Budget, Dashboard, Forecast, What if, the top bar, and `skl forecast`.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `plan_id` | TEXT | The budget year. |
| `planning_category` | TEXT | The line. |
| `period` | TEXT | Empty string `''`: the line's every-month amount. `YYYY-MM`: an amount for that month only, which replaces the every-month amount. One-month rows now come only from `skl budget set --period`, an unused route, or older data. |
| `amount_cents` | INTEGER | Monthly amount in cents, positive for cost and income lines alike. Stored gross: it includes the line's yearly bill shares (see [Easy to get wrong](#easy-to-get-wrong)). The `Paychecks` line's budget comes from Settings, Salary instead. |
| `source` | TEXT | Who set the every-month amount: `you` (typed or chosen by the person) or `suggested` (the app's amount from spending history). Default `suggested`. Set up budget starts lines marked `you` unticked. Only meaningful when `period` is `''`. |

### `budget_month_notes`

A note on one budget line for one month, shown in the line's panel.

- **Key**: `plan_id`, `planning_category` and `month`.
- **Links**: `plan_id` is a foreign key to `plans`, cascading.
- **Written by**: the note box in a line's panel on Budget (`setMonthNote`). Blank deletes the note. Each change adds a `change_log` row. No `skl` command.
- **Read by**: the Budget Month and Year tabs.

| Column | Type | Meaning |
| --- | --- | --- |
| `plan_id` | TEXT | The budget year. |
| `planning_category` | TEXT | The line. |
| `month` | TEXT | The month, `YYYY-MM`. |
| `note` | TEXT | The note, trimmed, up to 200 characters, never empty. |
| `updated_at` | TEXT | Timestamp of the last save. |

### `budget_notes`

Decisions and spending cuts carried over from a budget log kept before the app, shown on **Notes**.

- **Key**: `id`.
- **Links**: `plan_id` is a foreign key to `plans`, cascading.
- **Written by**: nothing in the running app. The rows came from a one-time import of the earlier log; the repository's write functions are used only by tests.
- **Read by**: `listBudgetNotes` (`GET /api/plans/:id/budget-notes`), for Notes.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The note's id. |
| `plan_id` | TEXT | The budget year. |
| `kind` | TEXT | `decision` (shown under locked decisions), `trim` (shown under spend trims) or `note` (never shown). |
| `text` | TEXT | The note's words. |
| `status` | TEXT | `locked`, `committed`, `pending` or empty. An empty decision shows as locked; a trim is listed as committed or pending. |
| `monthly_cents` | INTEGER | A trim's effect a month, in cents. Unclear: the sign is not settled (test rows are negative, and the screen prints it as stored). |
| `created_at` | TEXT | When it was recorded. |

### `budget_raises`

Extra money a spending line needs in certain months: once, every year in a month, or in a holiday's month. Shown under **Raises** on **Recurring: Yearly**.

- **Key**: `id`.
- **Links**: no `plan_id`; a raise lands in whichever plan covers its month. `planning_category` names the line. `calendar_id` and `holiday_key` point softly at `holiday_calendars` and `holidays`.
- **Written by**: **Add a raise** and its edit and remove buttons (`yearlyCostsService`). An edit archives the old row and adds a new one; nothing is deleted. Each change adds a `change_log` row. No `skl` command.
- **Read by**: `raiseMonths` in `src/domain/yearly-costs.ts`, which places raises as big months.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `planning_category` | TEXT | The spending line (not Charity). |
| `label` | TEXT | What it is for, such as `Holiday gifts`. |
| `amount_cents` | INTEGER | The extra amount in cents, above zero. |
| `when_kind` | TEXT | `once`, `every-year` or `holiday`. |
| `month` | TEXT | For `once`: the month, `YYYY-MM`. Otherwise empty. |
| `month_of_year` | TEXT | For `every-year`: the month of the year, `MM`. Otherwise empty. |
| `calendar_id` | TEXT | For `holiday`: the calendar, `us-national` for the built-in US holidays or an imported calendar's id. |
| `holiday_key` | TEXT | For `holiday`: the holiday's key in that calendar. |
| `count_in` | TEXT | For a holiday that spans two months: `start` (count it in the month it starts; the default) or `end`. |
| `created_at` | TEXT | Timestamp it was added. It is never placed before this month. |
| `archived_at` | TEXT | Timestamp it was removed or replaced by an edit; it is placed only before that month. Empty while active. |

### `categorization_log`

One row per filing made with the category picker, so it can be undone and listed under **Recent categorizations**.

- **Key**: `id`.
- **Links**, all soft: `source_transaction_id` to `transactions`, `rule_id` to `categorization_rules`, `adjustment_id` to `transaction_adjustments`, and `recurring_payee_key` with `recurring_account_id` to `recurring_choices`.
- **Written by**: every filing (`writeFiling` in `server/services/categorizationService.ts`), from Transactions, Waiting on you on the Dashboard, `skl file` and `skl review file` (one row per transaction filed). **Undo** sets `undone_at`.
- **Read by**: `listRecentCategorizations` (the last 30 days), and undo.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `created_at` | TEXT | Timestamp of the filing. |
| `source_transaction_id` | TEXT | The transaction that was filed. |
| `label` | TEXT | The merchant as shown at the time. |
| `from_category` | TEXT | The category shown before, or `Uncategorized`. |
| `to_category` | TEXT | The category chosen. A transfer filed from `skl` stores `Transfer (not spending)`. |
| `rule_id` | INTEGER | The rule this filing added, or empty if none. |
| `adjustment_id` | INTEGER | The correction this filing added, or empty if none. |
| `recurring_payee_key` | TEXT | When the filing changed a recurring mark: its merchant key. |
| `recurring_account_id` | TEXT | That mark's account. |
| `prior_recurring_choice_json` | TEXT | JSON of the recurring mark before the filing, or empty if there was none. |
| `written_recurring_choice_json` | TEXT | JSON of the mark the filing left, or empty if it removed one or touched none. |
| `undone_at` | TEXT | Timestamp of the undo. Empty means not undone. |

### `categorization_rules`

Rules that file transactions: give a category to rows that have none, or treat matches as transfers, or leave them out.

- **Key**: `id`. Rules run in order of `priority`, then `id`.
- **Links**: `account_id` points softly at `accounts`. `to_category` is a category name that then rolls up through `category_mappings`. `categorization_log.rule_id` points here.
- **Written by**: a filing with the rule switch on, and `skl file "<merchant>" "<category>" --all`. **Settings, Bank connection** (delete, **Rebuild learned rules**). The interview's **How to start filing** step (starter rules). Undo removes the rule a filing added.
- **Read by**: `applyRules` (`src/domain/rules.ts`) wherever transactions are read, and the rules list on Settings, Bank connection.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. On equal priority, the older rule wins. |
| `priority` | INTEGER | Lower runs first. Default 100. In use: 100 or just under for rules set by hand, 400 learned from a bank memo, 500 learned from a merchant, 899 and 900 for starter rules. |
| `memo_contains` | TEXT | Matches whole words in the memo (or the description when the memo is blank), ignoring case. Empty means no condition. |
| `payee_contains` | TEXT | Matches whole words in the payee. Rules made by filing store the merchant key here. |
| `description_contains` | TEXT | Matches whole words in the description. |
| `mcc` | TEXT | Matches the merchant category code exactly. |
| `account_id` | TEXT | Matches one account. |
| `amount_cents` | INTEGER | Matches an exact signed amount in cents. |
| `amount_min_cents` | INTEGER | Lowest signed amount that matches, in cents, inclusive. |
| `amount_max_cents` | INTEGER | Highest signed amount that matches, in cents, inclusive. Every condition given must match; a rule with no condition never matches. |
| `action` | TEXT | `categorize` (the default: fill `to_category` on a row with no category), `transfer` (treat as a transfer) or `exclude` (leave out). |
| `to_category` | TEXT | The category for `categorize`. Empty on a `categorize` rule means a starter rule that holds the row back unfiled. |
| `note` | TEXT | Where the rule came from, such as `Set from Transactions`, `Set from the command line`, `Learned from ...` (Rebuild learned rules replaces these) or `Starter rule: ...`. |
| `created_at` | TEXT | Filled by SQLite as `YYYY-MM-DD HH:MM:SS` (UTC). Never read. |

### `category_mappings`

Which budget line each incoming category rolls up into. A category maps to itself to exist as a line in the pickers.

- **Key**: `source_category`.
- **Links**: `source_category` matches `transactions.source_category` and rule and correction categories; the name `Uncategorized` stands for rows with none. `planning_category` is the line name.
- **Written by**: **Settings, Mappings**; **Create** in the category picker; the interview's filing step (the standard categories); the sample bank. A mapping is never deleted, and the lines the app's own figures read cannot be mapped to another name.
- **Read by**: `classify` wherever spending is totaled, and every category picker.

| Column | Type | Meaning |
| --- | --- | --- |
| `source_category` | TEXT, key | The incoming category name, matched exactly. |
| `planning_category` | TEXT | The budget line it counts under. |

### `category_settings`

Per-line settings: whether a line is a fixed cost.

- **Key**: `planning_category`.
- **Links**: the line name.
- **Written by**: the **Fixed cost** switch in a line's panel on Budget (`setCategoryRecurring`), and the budget seed, which sets it from history unless the person set it.
- **Read by**: Budget (fixed and variable costs), the Dashboard's Fixed costs, the top bar, and the Recurring screen's budget check.

| Column | Type | Meaning |
| --- | --- | --- |
| `planning_category` | TEXT, key | The line. |
| `recurring` | INTEGER 0/1 | 1: a fixed cost. 0: variable. Empty: not decided. |
| `recurring_source` | TEXT | Who set `recurring`: `auto` (from history) or `user` (the person; never overwritten). Empty if never set. |
| `pinned` | INTEGER 0/1 | No longer used. It once meant "the person set this line's amount"; `budget_lines.source` does that now. Its only writer is a route nothing calls, and nothing reads it. |

### `change_log`

An audit trail of changes to budget lines, dated changes, big months, month notes, yearly bills, raises and holiday calendars. Rows are only ever added.

- **Key**: `id`, which gives the order.
- **Links**: `entity_id` points softly at the changed thing, in a form set by `entity_type`.
- **Written by**: `appendChange` in `src/data/repo.node.ts`, inside the same save as each budget change (actor `USER`), and `log()` in `src/data/yearly-costs.store.ts` for yearly bills, raises and calendars (actor `app`).
- **Read by**: `src/data/yearly-costs.store.ts`, which reads a bill's first `bill` row for its yearly amount when it was added. `getChangeLog` exists but nothing calls it.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `entity_type` | TEXT | What changed: `budget_line`, `budget_change`, `big_month`, `month_note`, `yearly_bill`, `raise`, `holiday_calendar` or `expected_charge`. |
| `entity_id` | TEXT | Which one. `budget_line`: `<planId>:<line>:<period or empty>`. `budget_change`: `budget_change:<planId>:<line>`. `big_month`: `big_month:<id>`. `month_note`: `month_note:<planId>:<line>:<YYYY-MM>`. The rest: the bill, raise or calendar id. |
| `field` | TEXT | What part changed. `budget_line`: `amount_cents`. `budget_change`: `cleared`, `from <YYYY-MM>` or `goal <goalId> from <YYYY-MM>`. `big_month`: `added`, `changed` or `deleted`. `month_note`: `note`. `yearly_bill`: `terms`, `bill`, `shares` or `event`. `raise`: `raise`. `holiday_calendar`: `calendar`, `on` or `holidays`. `expected_charge`: `created`, `changed` or `removed`. |
| `old_value` | TEXT | The value before, as text or JSON. On `budget_line` rows, amounts are cents with yearly bill shares taken out; on `budget_change` rows they are gross, shares included. Empty for something new. |
| `new_value` | TEXT | The value after. Empty when removed or cleared. |
| `timestamp` | TEXT | Timestamp of the change. |
| `actor` | TEXT | `USER` for budget changes, `app` for yearly bills, raises and calendars. |

### `data_quality_flags`

Problems with the data carried over from the budget log kept before the app, and how each was resolved, shown on **Notes**.

- **Key**: `id`.
- **Links**: `plan_id` is a foreign key to `plans`, cascading.
- **Written by**: nothing in the running app (the same one-time import as `budget_notes`).
- **Read by**: `listDataQualityFlags`, for Notes.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The flag's id. |
| `plan_id` | TEXT | The budget year. |
| `label` | TEXT | The problem in a few words. |
| `detail` | TEXT | More about it, or empty. |
| `status` | TEXT | `open` or `resolved`; anything but `open` reads as resolved. |
| `resolution` | TEXT | How it was resolved, or empty. |
| `created_at` | TEXT | When it was recorded. |

### `expected_charges`

Monthly charges the household expects but has not paid yet, such as a new gym or a new phone plan. Recurring: Monthly shows each one from its start month on and counts it in the month's remaining due until a payment for it comes in: a spending transaction that month with the same shown merchant name (any capitals), an amount within 10%, and the same account when one is set. Once the recurring finder has a series for the same name (and account, when set), the expected charge is no longer shown, so nothing is counted twice.

- **Key**: `id`.
- **Links**: `account_id` points softly at `accounts`; `planning_category` names a spending line.
- **Written by**: **Add a recurring charge**, **Not in my spending yet**, Every month, and **Edit** and **Remove** under **Charges you expect**, on **Recurring: Monthly** (`expectedChargesService`). Each change adds a `change_log` row. No `skl` command.
- **Read by**: `expectedForMonth` (`src/domain/expected-charges.ts`), on Recurring: Monthly.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `label` | TEXT | The name, as the charge is expected to show on a statement, up to 200 characters. |
| `amount_cents` | INTEGER | Amount expected each month, in positive cents. |
| `planning_category` | TEXT | The spending line (not Charity). |
| `account_id` | TEXT | The account it will be paid from, or empty for any account. |
| `day_of_month` | INTEGER | The day it is due, 1 to 31; a shorter month uses its last day. |
| `start_month` | TEXT | The first month it is expected, such as `2027-01`. |
| `created_at` | TEXT | Timestamp it was added. |
| `archived_at` | TEXT | Timestamp it was removed. Empty while active. |

### `goal_account_links`

Which accounts fund which goal: an account's entire balance, or a fixed amount of it.

- **Key**: `goal_id` and `account_id`. An account's entire balance can go to only one goal (index `goal_account_links_entire_once`).
- **Links**: foreign keys to `goals.id` and `accounts.id`, cascading.
- **Written by**: the accounts dialog on a goal card on **Goals** (all of a goal's links replaced at once), archiving a goal (clears them), `skl goal link <goalId> <accountId> entire|fixed [<dollars>]` and `skl goal unlink <goalId> <accountId>` (file).
- **Read by**: `goalFunding` and `accountFundingSummaries` in `src/domain/goals.ts`; Goals, the Dashboard's goals card, What if, and `skl goal list`. A link to an archived or missing account is ignored.

| Column | Type | Meaning |
| --- | --- | --- |
| `goal_id` | TEXT | The goal. |
| `account_id` | TEXT | The account. |
| `mode` | TEXT | `entire` (the whole balance) or `fixed` (a set amount). |
| `amount_cents` | INTEGER | For `fixed`: the amount in cents, zero or more. It counts in full even if the balance later falls below it. Empty for `entire`. |
| `updated_at` | TEXT | Timestamp of the last save. Unclear: written, never read. |

### `goals`

Savings goals: a target, a date, the accounts that fund it, and optionally a monthly cost that starts once it is reached (such as a mortgage). Goals are for tracking: saving for one never changes the budget or the Forecast.

- **Key**: `id`.
- **Links**: `goal_account_links` (foreign key); soft links from `budget_changes.goal_id`, `what_if_rows.ref_id` and `what_if_goal_picks.goal_id`; `ongoing_budget_line` names a line.
- **Written by**: **Goals** (add, edit, archive, delete, **Start this cost**, **Mark complete**) and `skl goal add <id> <name> <dollars> [YYYY-MM-DD]` (file), which never sets the ongoing cost or completion.
- **Read by**: `src/domain/goals.ts`, What if (`ladderGoalsFrom` and `plannedGoalCosts` in `src/domain/what-if.ts`), the Forecast (a goal's cost only, when switched on in a what-if), the Dashboard, and `skl goal list`.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The goal's id. |
| `name` | TEXT | The goal's name, required. |
| `goal_type` | TEXT | The template: `emergency_fund`, `home_down_payment`, `car`, `vacation`, `wedding`, `education`, `retirement` (may also use retirement accounts) or `savings` (custom, the default). |
| `target_amount_cents` | INTEGER | The amount to save, in cents, above zero. |
| `target_date` | TEXT | When it is wanted, `YYYY-MM-DD`. Empty means no date. |
| `priority` | INTEGER | Sort order, default 0. |
| `current_amount_cents` | INTEGER | Saved outside any linked account, in cents, zero or more. Added to the linked balances. |
| `planned_monthly_cents` | INTEGER | **Planned per month**: what What if saves for it each month, in cents. 0 means save what the target date needs. |
| `notes` | TEXT | Free text, default empty. |
| `archived_at` | TEXT | Timestamp when archived; archiving clears its account links. Empty while active. |
| `ongoing_monthly_cents` | INTEGER | A monthly cost the goal brings once reached, in cents. 0 means none. Cannot change after the cost has started. |
| `ongoing_started_period` | TEXT | The month the cost went into the budget, `YYYY-MM`, set by **Start this cost** or **Mark complete**. Empty while it is still a plan. |
| `ongoing_budget_line` | TEXT | The line the started cost went into. Used only for wording on the card. |
| `completed_at` | TEXT | Timestamp of **Mark complete**. Reaching the target does not set it. |

### `history`

The change history: one line per thing someone did, such as changing a budget line or filing a transaction. Rows are only added or joined, never edited by hand. One person's changes to one thing within 10 minutes of the first, told in the same words, are joined into one row, which replaces the earlier one with a new `id`. `change_log` and `categorization_log` are kept as they are.

- **Key**: `id`, which gives the order.
- **Links**: `thing_id` points softly at the changed thing, in a form set by `kind`. It can point at a thing that no longer exists.
- **Written by**: `historyStore` (`src/data/history.store.ts`).
- **Read by**: `historyStore`: the lines newest first, who has a line, and who added and last changed each goal and what-if.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number, never reused. |
| `started_at` | TEXT | Timestamp of the first change joined into this row. |
| `at` | TEXT | Timestamp of the last one. |
| `who` | TEXT | A code, never a sign-in address: `me`, `partner`, `auto`, `server`, `unknown`, or `app` (this computer, with no sign-in settings). |
| `verb` | TEXT | `added`, `changed`, `deleted`, `filed` or `did` (anything else, such as archiving or a sync). |
| `kind` | TEXT | What sort of thing: `budget`, `transaction`, `what-if`, `goal`, `wish`, `recurring`, `account` or `setting`. The database has no fixed list. |
| `thing_id` | TEXT | Which one. |
| `said` | TEXT | The line in words, without its values. |
| `thing_name` | TEXT | The thing's name at the time, or empty. |
| `old_value` | TEXT | The value before, as shown, or empty. |
| `new_value` | TEXT | The value after, as shown, or empty. |

### `holdings`

Investment positions (one row per security) that the bank feed reported for an account. Each sync replaces an account's set.

- **Key**: none; rows have only SQLite's hidden row number.
- **Links**: `account_id` points softly at `accounts`.
- **Written by**: the bank sync (`replaceHoldings`).
- **Read by**: Unclear: nothing. `getHoldings` exists, but no screen, route or command calls it. All holdings on Accounts is a sum of balances, not this table.

| Column | Type | Meaning |
| --- | --- | --- |
| `account_id` | TEXT | The account. |
| `symbol` | TEXT | The ticker, or empty. |
| `description` | TEXT | The security's name. |
| `shares` | TEXT | Number of shares, kept as the feed's text. |
| `cost_basis_cents` | INTEGER | Cost basis in cents, or empty. |
| `market_value_cents` | INTEGER | Market value in cents, or empty. |
| `purchase_price_cents` | INTEGER | Purchase price in cents, or empty. |
| `currency` | TEXT | The holding's currency, or empty. |
| `as_of` | TEXT | Timestamp when the app saved the row (not the feed's date). |

### `holiday_calendars`

Holiday calendars imported from `.ics` files. The built-in US national holidays are not stored here; their switch is the `holiday_us_national` setting.

- **Key**: `id`, such as `imported-1`.
- **Links**: `holidays` (foreign key, cascading); `budget_raises.calendar_id` points here softly.
- **Written by**: the interview's **Holidays** step and **Holiday calendars** on **Recurring: Yearly**: **Import a calendar file**, **Replace from a new file**, the switch and delete (`server/services/holidayService.ts`). Delete is refused while a raise uses the calendar. Each change adds a `change_log` row.
- **Read by**: Yearly bills, raise placement, and the notice that a calendar is running out.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The calendar's id. |
| `name` | TEXT | The name typed at import, such as `School holidays`. |
| `on` | INTEGER 0/1 | Whether the calendar is switched on for picking holidays. A new import starts on. Unclear whether this is intended: when placing raises, `forProjection` in `server/services/holidayService.ts` uses every imported calendar and the US national holidays whether or not they are on. |
| `imported_at` | TEXT | Timestamp of the last import. |
| `covers_through` | TEXT | The start date of the calendar's latest holiday, `YYYY-MM-DD`. Under a year away with a raise tied to it, the app warns that the calendar is running out. |

### `holidays`

The holidays from imported calendars, one row per holiday per year. Repeating entries are expanded up to 10 years ahead.

- **Key**: `calendar_id`, `key` and `start_date`.
- **Links**: `calendar_id` is a foreign key to `holiday_calendars`, cascading.
- **Written by**: importing or replacing a calendar file (`replaceHolidaysFrom`), which replaces the holidays from the file's first date on.
- **Read by**: raise placement and the holiday picker.

| Column | Type | Meaning |
| --- | --- | --- |
| `calendar_id` | TEXT | The calendar. |
| `key` | TEXT | A short form of the holiday's name that stays the same each year. |
| `name` | TEXT | The holiday's name from the file. |
| `start_date` | TEXT | First day, `YYYY-MM-DD`. |
| `end_date` | TEXT | Last day, `YYYY-MM-DD`, inclusive. |

### `maaser_marks`

Marks on single transactions for the charity pot's ledger (maaser is the code's word for the pot). A mark never changes the transaction itself.

- **Key**: `source_transaction_id`.
- **Links**: points softly at `transactions`. When a pending row settles under a new id, the sync moves the mark to the new row.
- **Written by**: the pot column on **Transactions**: **Counts toward the pot** on a gift and **Income for the pot** on an income row.
- **Read by**: the charity pot ledger (`src/domain/maaser-marks.ts`, `src/domain/maaser-pot.ts`) on Budget, Charts and Transactions, and the budget seed.

| Column | Type | Meaning |
| --- | --- | --- |
| `source_transaction_id` | TEXT, key | The transaction. |
| `kind` | TEXT | `not_maaser`: a gift left out of the pot's ledger (it still counts as Charity spending). `income`: an income row that counts only in part, or not at all. |
| `counted_cents` | INTEGER | For `income`: the part that counts, in cents, no more than the row's size. Empty with `income` means none of it counts. Always empty for `not_maaser`. |
| `updated_at` | TEXT | Timestamp of the last save. |

### `merchant_renames`

Names to show in place of a bank's merchant names. Renames apply when data is read; transactions are never rewritten.

- **Key**: `source_key`.
- **Links**: matches the bank's merchant name softly.
- **Written by**: **Settings, Merchants**: **Save rename**, **Remove**, and **Accept** on a suggested merge.
- **Read by**: Reports, Transactions, the merchant page and Settings, Merchants; yearly bills match payments by the shown name.

| Column | Type | Meaning |
| --- | --- | --- |
| `source_key` | TEXT, key | The bank's name, lower-cased and trimmed. |
| `source_name` | TEXT | The bank's name as picked, up to 200 characters. |
| `display_name` | TEXT | The name to show, up to 200 characters. |
| `created_at` | TEXT | Timestamp of the last save. |

### `merchant_suggestion_dismissals`

Suggested merchant merges that were dismissed, so they are not offered again.

- **Key**: `id`, made of the kind and the two names in sorted order.
- **Links**: merchant names, softly.
- **Written by**: **Dismiss** and **Show again** on **Settings, Merchants**.
- **Read by**: Settings, Merchants.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | `<kind>\|<name>\|<name>`. |
| `kind` | TEXT | `same-letters` (names differ only in case, spaces or punctuation), `same-person` (two Zelle names for one person) or `payment` (a name that is another name followed by "Payment"). |
| `from_name` | TEXT | The name that would have changed. |
| `into_name` | TEXT | The name it would have become. |
| `created_at` | TEXT | Timestamp of the dismissal. |

### `plans`

Budget years.

- **Key**: `id`, such as `plan-2026`.
- **Links**: `budget_lines`, `budget_changes`, `budget_big_months`, `budget_month_notes`, `budget_notes`, `data_quality_flags`, `snapshot_history`, `scenarios` and `yearly_bill_shares` point here with cascading foreign keys.
- **Written by**: the interview's **Make this year's budget**, the next year's button on Budget (it names the year, such as **Start 2027 budget**), and `skl plan create <id> <name> <start YYYY-MM-DD> <end YYYY-MM-DD>` (file). Plans are never deleted by the app.
- **Read by**: every screen that shows a budget; `skl plan list`; `planForMonth` and `currentPlan` in `src/domain/plan-choice.ts` pick the plan for a date.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The plan's id. |
| `name` | TEXT | The name shown, such as `2026`. |
| `start_date` | TEXT | First day, `YYYY-MM-DD`. |
| `end_date` | TEXT | Last day, `YYYY-MM-DD`. Once its month has passed, the plan is over and its budget can no longer be changed. |
| `created_at` | TEXT | Timestamp it was made. |

### `pot_accounts`

Only the HSA uses this table. Every account that is or was the HSA's account. Moving the HSA to another account never removes a row, so the earlier account's history keeps counting. The charity pot is not stored here; its account is `accounts.maaser_pot`.

- **Key**: `pot_id` and `account_id`.
- **Links**: `pot_id` is a foreign key to `pots`, cascading; `account_id` points softly at `accounts`.
- **Written by**: choosing the HSA's account adds a row, or makes an earlier one the current one again; forgetting an earlier account deletes its row. The current account cannot be forgotten.
- **Read by**: the HSA's rules, which decide which accounts read as the HSA's.

| Column | Type | Meaning |
| --- | --- | --- |
| `pot_id` | TEXT | The pot, `hsa`. |
| `account_id` | TEXT | The account. |
| `current` | INTEGER 0/1 | 1 for the account in use now; at most one per pot. Earlier accounts are 0 and still count. |
| `added_at` | TEXT | Timestamp the account was first chosen. Choosing it again keeps this value. |

### `pot_marks`

Only the HSA uses this table. Marks on single transactions for the HSA's ledger, the way `maaser_marks` works for the charity pot. A mark never changes the transaction itself.

- **Key**: `pot_id` and `source_transaction_id`.
- **Links**: `pot_id` is a foreign key to `pots`, cascading; `source_transaction_id` points softly at `transactions`.
- **Written by**: marking a row "not for the HSA".
- **Read by**: the HSA's ledger.

| Column | Type | Meaning |
| --- | --- | --- |
| `pot_id` | TEXT | The pot, `hsa`. |
| `source_transaction_id` | TEXT | The transaction. |
| `kind` | TEXT | `not_hsa`: a deposit or a medical payment left out of the HSA's ledger. It still counts wherever else it counted. |
| `updated_at` | TEXT | Timestamp of the last save. |

### `pot_year_limits`

Only the HSA uses this table. The HSA's yearly limit, typed by the person for each year. The app ships no limits of its own.

- **Key**: `pot_id` and `year`.
- **Links**: `pot_id` is a foreign key to `pots`, cascading.
- **Written by**: typing or confirming the year's limit.
- **Read by**: the HSA's ledger. A year with no limit typed uses the latest earlier year's limit, shown as not yet confirmed.

| Column | Type | Meaning |
| --- | --- | --- |
| `pot_id` | TEXT | The pot, `hsa`. |
| `year` | INTEGER | The calendar year, such as `2026`. |
| `limit_cents` | INTEGER | The limit in cents, zero or more. |
| `confirmed` | INTEGER 0/1 | 1 once the person has typed or confirmed this year's limit. |

### `pots`

Only the HSA uses this table and its settings. It is built so a later kind of pot can be stored here too. The charity pot keeps its own stored form (the `charity_pot` setting, `accounts.maaser_pot` and `maaser_marks`) and is not stored here. Nothing is stored until the HSA is first saved, and it is off by default.

- **Key**: `id`, `hsa` for the HSA.
- **Links**: `pot_accounts`, `pot_year_limits` and `pot_marks` point here with cascading foreign keys.
- **Written by**: saving the HSA's settings. Saving again updates the row in place, so its accounts, limits and marks are kept.
- **Read by**: the HSA's rules and ledger.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The pot's id. |
| `kind` | TEXT | What kind of pot it is: `health` for the HSA. The database has no fixed list; the app checks it. |
| `name` | TEXT | The name shown, such as `HSA`. |
| `on` | INTEGER 0/1 | Whether the HSA is switched on. Off changes no figure. |
| `start_month` | TEXT | `YYYY-MM`. The ledger's running totals count from the first day of this month. |
| `settings` | TEXT | The HSA's own settings as JSON: the categories that count as medical spending. A value that does not parse reads as `{}`. |
| `updated_at` | TEXT | Timestamp of the last save. |

### `recurring_choices`

Corrections to recurring-charge detection: **Not recurring** hides a series, and **Mark as recurring** makes one at a chosen cadence. A choice covers all of a merchant's charges on an account, or only charges near one amount.

- **Key**: `payee_key`, `account_id` and `amount_cents`.
- **Links**: `payee_key` is a merchant key; `account_id` points softly at `accounts`. `categorization_log` keeps copies for undo.
- **Written by**: **Recurring, Charges** (**Not recurring**, **Show again**), the repeat button and **This repeats** on Transactions, `skl recurring mark "<merchant>" <dollars|all> <cadence>`, `skl recurring hide "<merchant>"` and `skl recurring unmark "<merchant>"`.
- **Read by**: `detectRecurring` (`src/domain/recurring.ts`), on Recurring, the Dashboard and Transactions; `skl recurring list`.

| Column | Type | Meaning |
| --- | --- | --- |
| `payee_key` | TEXT | The merchant key. |
| `account_id` | TEXT | The account. |
| `amount_cents` | INTEGER | The charge size covered, in positive cents; charges within 35% of it match. 0 (the default) means every charge from the merchant. |
| `choice` | TEXT | `recurring` or `not_recurring`. |
| `cadence` | TEXT | How often: `weekly`, `biweekly`, `monthly`, `quarterly` or `annual`. Set exactly when `choice` is `recurring`. |
| `label` | TEXT | The name shown, up to 200 characters, kept so a hidden charge can still be listed. |
| `created_at` | TEXT | Timestamp of the last save. Where two choices overlap, the newer wins. |

### `scenario_expense_deltas`

Amounts added to or cut from budget lines in a scenario. These belong to the retired Scenarios screen; What if keeps its changes in `what_if_changes` instead.

- **Key**: `id`.
- **Links**: `scenario_id` is a foreign key to `scenarios`, cascading; `planning_category` names a line.
- **Written by**: only `upsertScenario`, which rewrites the stored rows unchanged when a what-if is renamed. Unclear: no current path creates rows; any present are older data.
- **Read by**: `listScenarios` and `getScenario`. For what-ifs, `applyWhatIfs` replaces them, so they have no effect.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `scenario_id` | TEXT | The scenario. |
| `planning_category` | TEXT | The line. |
| `period` | TEXT | One month, `YYYY-MM`, or empty for every month. |
| `delta_cents` | INTEGER | Signed: positive adds to the line, negative cuts it, in cents. |
| `from_period` | TEXT | When `period` is empty: the first month it applies, `YYYY-MM`, or empty for every month. |

### `scenario_income_steps`

Steps of a scenario's scheduled income: net monthly income from a month until the next step. From the retired Scenarios screen.

- **Key**: `id`.
- **Links**: `scenario_id` is a foreign key to `scenarios`, cascading. Used only when `scenarios.income_kind` is `schedule`.
- **Written by**: only `upsertScenario` on a rename. Unclear: nothing makes a `schedule` income now; any rows are older data.
- **Read by**: `listScenarios` and `getScenario`, and `applyIncomeRamp` in `src/domain/scenario.ts`.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `scenario_id` | TEXT | The scenario. |
| `from_period` | TEXT | First month of the step, `YYYY-MM`. |
| `net_monthly_cents` | INTEGER | Take-home income a month from then, in cents. |

### `scenario_line_overrides`

A scenario's change to one line: cut to zero or set to an amount, with a note. From the retired Lifestyle view.

- **Key**: `scenario_id` and `planning_category`.
- **Links**: `scenario_id` is a foreign key to `scenarios`, cascading; `planning_category` names a line.
- **Written by**: only `upsertScenario` on a rename. Unclear: no current path creates rows.
- **Read by**: `listScenarios` and `getScenario`; set aside for what-ifs, so no effect today.

| Column | Type | Meaning |
| --- | --- | --- |
| `scenario_id` | TEXT | The scenario. |
| `planning_category` | TEXT | The line. |
| `amount_cents` | INTEGER | The line's replacement monthly amount in cents, or empty for none. |
| `cut` | INTEGER 0/1 | 1: the line is cut to zero. |
| `note` | TEXT | Free text, default empty. |
| `base_amount_cents` | INTEGER | The line's amount when saved, shown only to say the budget has moved since; never in a total. Empty if not recorded. |
| `updated_at` | TEXT | Timestamp sent by the screen. Unclear: nothing reads it. |

### `scenarios`

Named scenarios on a budget year. A scenario with a `what_if_settings` row is a what-if, and the What if screen and the **Real numbers** menu list it. Others are left over from the retired Scenarios and Lifestyle screens and are offered nowhere. For a what-if, the changes live in the `what_if_*` tables and the income columns here are not used.

- **Key**: `id`. The screen makes `whatif-<random>`; `skl what-if add` makes one from the name.
- **Links**: `plan_id` is a foreign key to `plans`, cascading. Every `scenario_*` and `what_if_*` table points here with a cascading foreign key.
- **Written by**: **New what-if**, rename and delete on **What if**; `skl what-if add "<name>" ...`.
- **Read by**: What if, the top bar's what-if menu, `skl what-if list`, `skl what-if check`, and `skl forecast` and `skl runway` with `--what-if`.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The scenario's id. |
| `plan_id` | TEXT | The budget year it belongs to. |
| `name` | TEXT | The name shown, required. |
| `is_default` | INTEGER 0/1 | Unclear: no current effect. Nothing reads it, and a new what-if writes 0. |
| `income_kind` | TEXT | `plan` (the budget's income lines), `custom` (a flat take-home amount from a month) or `schedule` (steps in `scenario_income_steps`). Any other value reads as `plan`. A what-if always writes `plan`. |
| `income_tier_id` | TEXT | Unclear: always empty, never read. |
| `income_mode` | TEXT | Unclear: always empty, never read. |
| `income_start_period` | TEXT | For `custom`: the month it starts, `YYYY-MM`. |
| `income_custom_cents` | INTEGER | For `custom`: take-home income a month, in cents. |
| `created_at` | TEXT | Timestamp it was made. |

### `simplefin_state`

The bank connection's state. There is only ever one row.

- **Key**: `id`, always 1.
- **Links**: none.
- **Written by**: **Connect**, reconnect and stop syncing on **Settings, Bank connection**, and the end of every sync (**Sync**, `skl sync`, or the sync on opening).
- **Read by**: the connection status on Settings and the top bar, the warning about banks that need you, and the sync itself.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Always 1. |
| `access_url` | TEXT | The SimpleFIN access address, with the sign-in built in. It is a secret: never print or share it. Empty means not connected. |
| `last_synced_at` | TEXT | Timestamp of the last sync that read at least one account. Empty means never. |
| `earliest_backfilled` | TEXT | The earliest date asked of the bank so far, `YYYY-MM-DD`, so older history is not fetched twice. Empty means none yet. |
| `last_errors` | TEXT | JSON list of the last sync's problems, each `{code, message, accountId, connectionId, connectionName}`. Codes include `gen.auth` (the connection needs a new setup token), `con.auth` (one bank needs a sign-in), `gen.api` and `gen.unknown`. Default `[]`. |

### `snapshot_history`

Readings of Drawable and average monthly spending at points in time, shown as snapshots on **Notes**.

- **Key**: `id`.
- **Links**: `plan_id` is a foreign key to `plans`, cascading.
- **Written by**: `writeSnapshot` in `server/services/snapshotService.ts`, after each successful bank sync. Some rows came from the one-time import of the earlier budget log.
- **Read by**: Notes (the last reading each day).

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The reading's id. |
| `plan_id` | TEXT | The budget year covering that day. |
| `as_of` | TEXT | When the reading was taken: a timestamp, or a date on imported rows. |
| `drawable_cents` | INTEGER | Drawable at that time, in cents. |
| `burn3mo_cents` | INTEGER | Average spending a month over the last 3 complete months, in cents (saving left out). Older rows were rescaled and are approximate. |
| `burn12mo_cents` | INTEGER | The same over the last 12 complete months. |
| `note` | TEXT | `auto (post-sync)` (shown as After a sync), or text marking an imported starting point. |
| `created_at` | TEXT | Timestamp it was saved. |

### `sync_runs`

No longer used. The name suggests a log of bank syncs, but no code writes or reads it; sync results are kept only in `simplefin_state.last_errors`.

- **Key**: `id`.
- **Links**: none.
- **Written by**: nothing. **Read by**: nothing.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `source` | TEXT | Unclear: never written. Presumably the feed's name. |
| `started_at` | TEXT | Unclear: never written. |
| `finished_at` | TEXT | Unclear: never written. |
| `status` | TEXT | Unclear: never written. |
| `inserted` | INTEGER | Unclear: never written. Default 0. |
| `updated` | INTEGER | Unclear: never written. Default 0. |
| `message` | TEXT | Unclear: never written. |

### `transaction_adjustments`

Corrections to single transactions: treat as a transfer, leave out, or file under another category. They apply when data is read; the transaction row never changes.

- **Key**: `id`.
- **Links**: `source_transaction_id` points softly at `transactions`; `categorization_log.adjustment_id` points here.
- **Written by**: a filing on Transactions that applies to one row (a row that already has a category, or the rule switch off), and `skl file "<merchant>" "<category>"` without `--all`. Undo deletes it. Two routes, `POST` and `DELETE /api/transaction-adjustments`, also write it, but nothing calls them.
- **Read by**: `applyAdjustments` (`src/domain/adjustments.ts`) wherever transactions are totaled.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `match_kind` | TEXT | `id` (one row by `source_transaction_id`; all the app writes now) or `category_amount` (every row with `match_category` and, if set, `match_amount_cents`; older data only). |
| `source_transaction_id` | TEXT | For `id`: the transaction. Otherwise empty. |
| `match_category` | TEXT | For `category_amount`: the incoming category to match. |
| `match_amount_cents` | INTEGER | For `category_amount`: the exact signed amount, or empty for any amount. |
| `action` | TEXT | `exclude` (leave out), `transfer` (treat as a transfer) or `recategorize` (file under `to_category`, and stop treating it as a transfer or saving). When several match: exclude, then recategorize, then transfer. |
| `note` | TEXT | Where it came from, such as `Set from Transactions` or `Set from the command line`. |
| `to_category` | TEXT | For `recategorize`: the category. Otherwise empty. |

### `transaction_notes`

A note on a single transaction.

- **Key**: `source_transaction_id`.
- **Links**: points softly at `transactions`. When a pending row settles under a new id, the sync moves the note.
- **Written by**: the note icon on **Transactions**, and a filing that includes a note. An empty note deletes the row; undo leaves notes alone.
- **Read by**: Transactions (shown and searched) and the Dashboard.

| Column | Type | Meaning |
| --- | --- | --- |
| `source_transaction_id` | TEXT, key | The transaction. |
| `note` | TEXT | The note, trimmed, up to 1,000 characters. |
| `updated_at` | TEXT | Timestamp of the last save. |

### `transactions`

Every transaction as the bank feed or import sent it. Categories, transfers and corrections are applied when the data is read and never written back here.

- **Key**: `source_transaction_id`. Bank-feed ids look like `simplefin:<account>:<transaction>`; sample ids look like `demo-2026-03-001`.
- **Links**: `account_id` points softly at `accounts`. `transaction_notes`, `maaser_marks`, `transaction_adjustments`, `categorization_log` and `yearly_bill_events` point here softly. `source_category` rolls up through `category_mappings`.
- **Written by**: the bank sync (`upsertTransactions`; a row seen again is updated in place) and the sample bank loader. The sync marks a pending row deleted when it settles under a new id.
- **Read by**: `getTransactions` (skips deleted rows), then the steps in [How the figures are derived](#how-the-figures-are-derived), on nearly every screen; `skl actuals rollup`, and `skl forecast`, `skl runway` and `skl what-if check` through their routes (yearly bills and the What if screen's lifestyle groups come from transactions).

| Column | Type | Meaning |
| --- | --- | --- |
| `source_transaction_id` | TEXT, key | The transaction's id. |
| `account_id` | TEXT | The account. |
| `date` | TEXT | `YYYY-MM-DD`: the posted date, or the date it was made while still pending. |
| `amount_cents` | INTEGER | Signed cents: negative is money out, positive is money in. |
| `source_category` | TEXT | The category the feed sent. Always empty from the bank feed (rules fill it at read time); the sample and older imports have one. Empty reads as `Uncategorized`. |
| `merchant` | TEXT | The merchant name: the payee, or else the description. |
| `is_transfer` | INTEGER 0/1 | Whether the feed said it is a transfer. The bank feed always writes 0; see [Easy to get wrong](#easy-to-get-wrong). |
| `source_updated_at` | TEXT | Unclear: the bank feed and the sample write empty; older imports may have a value in an unknown format. Never used. |
| `first_seen_at` | TEXT | Timestamp of the first save. Never read. |
| `last_seen_at` | TEXT | Timestamp of the latest save. Never read. |
| `sync_version` | INTEGER | Starts at 1 and goes up each time the feed sends the row again. Never read. |
| `is_deleted` | INTEGER 0/1 | 1: retired (a pending row that settled under a new id, or a superseded older import). Hidden from every read, and never revived by a sync. |
| `description` | TEXT | The feed's readable summary. Memo rules fall back to it. |
| `memo` | TEXT | The bank's raw memo, often empty from the bank feed. |
| `payee` | TEXT | The cleaned payee name; the main part of the merchant key. |
| `mcc` | TEXT | Merchant category code. Read only by rules with an `mcc` condition. |
| `pending` | INTEGER 0/1 | 1: not settled yet. It still counts. Read only to match a pending row to its settled one. |
| `source` | TEXT | Where the row came from: `simplefin` (the bank feed), `csv` (the sample bank) or `monarch` (an older import; the default). |

### `what_if_changes`

The changes inside one what-if: add a cost, change or cut a line, a car or mortgage loan, or a one-time cost.

- **Key**: `scenario_id` and `id`.
- **Links**: `scenario_id` is a foreign key to `scenarios`, cascading. Each change should have a `what_if_rows` row with kind `change` and the same id (a missing one reads as switched on, at the end). `planning_category` names a line.
- **Written by**: **Add a cost**, **Change a cost**, **Cut a cost**, **Car**, **Mortgage** and **One-time cost** on **What if** (the whole what-if is saved at once), and `skl what-if add "<name>" --raise|--set|--new "<line>" <dollars>` or `--once "<label>" <dollars> [--month YYYY-MM]`. `--raise` and `--set` store `change` (`--raise` adds the line's current amount first), `--new` stores `add`, `--once` stores `one-time`.
- **Read by**: `src/domain/what-if.ts` (the ladder, verdict and Check a salary), the Forecast and top bar while the what-if is on, and `skl what-if list`.

| Column | Type | Meaning |
| --- | --- | --- |
| `scenario_id` | TEXT | The what-if. |
| `id` | TEXT | The change's id within the what-if. |
| `position` | INTEGER | Order among the changes; a later change or cut on the same line wins. The order shown comes from `what_if_rows`. |
| `kind` | TEXT | `add` (a new cost a month), `change` (set a line to the amount), `cut` (set a line lower; 0 cuts it), `car` (a loan payment), `mortgage` (a loan payment plus property tax and insurance) or `one-time` (paid once). |
| `label` | TEXT | Its name, such as `New car`. Required. |
| `planning_category` | TEXT | The line it changes or adds (never an income line). `One-time cost` for one-time changes. |
| `amount_cents` | INTEGER | In cents, zero or more. `add`: the cost a month. `change` and `cut`: the line's new monthly amount. `one-time`: the whole amount. `car` and `mortgage`: a stored figure; the payment is worked out from the loan columns. |
| `from_period` | TEXT | `YYYY-MM`. For `one-time`, the month it is paid. For a loan, the month it starts and the down payment is paid. |
| `until_period` | TEXT | Last month it applies, `YYYY-MM`, inclusive, or empty for no end. |
| `loan_price_cents` | INTEGER | The price, in cents. Empty on everything but `car` and `mortgage`; empty means no loan. |
| `loan_down_payment_cents` | INTEGER | The down payment, in cents, no more than the price. Paid once, in `from_period`. |
| `loan_annual_rate` | REAL | The yearly interest rate as a fraction: `0.065` means 6.5%. |
| `loan_years` | INTEGER | The loan's length in years, 1 or more. |
| `loan_property_tax_year_cents` | INTEGER | `mortgage` only: property tax a year, in cents, added a twelfth a month. It continues after the loan is paid off. |
| `loan_insurance_year_cents` | INTEGER | `mortgage` only: insurance a year, in cents, with the same rules. |

### `what_if_goal_picks`

No longer used. It once listed which goals a what-if included; that moved into `what_if_rows`. The code only deletes its rows when a what-if is deleted.

- **Key**: `scenario_id` and `goal_id`.
- **Links**: `scenario_id` is a foreign key to `scenarios`, cascading; `goal_id` points softly at `goals`.
- **Written by**: nothing. **Read by**: nothing.

| Column | Type | Meaning |
| --- | --- | --- |
| `scenario_id` | TEXT | The what-if. |
| `goal_id` | TEXT | The goal. |
| `position` | INTEGER | Unclear: its order, by the name only; never read. |

### `what_if_rows`

A what-if's one ordered list, with a switch on each row: each change, each goal's saving, and each goal's ongoing cost.

- **Key**: `scenario_id`, `kind` and `ref_id`.
- **Links**: `scenario_id` is a foreign key to `scenarios`, cascading. `ref_id` points softly at `what_if_changes.id` (kind `change`) or `goals.id` (the goal kinds). A row whose target is gone is dropped; a goal with no row shows switched off at the bottom, so new goals arrive off.
- **Written by**: the switches, the up and down arrows, and adding a change on **What if**; `skl what-if add` adds one switched-on row.
- **Read by**: `whatIfList`, the ladder, the verdict and the Forecast in `src/domain/what-if.ts` and `src/domain/cash-forecast.ts`.

| Column | Type | Meaning |
| --- | --- | --- |
| `scenario_id` | TEXT | The what-if. |
| `kind` | TEXT | `change`, `goal-saving` (counts toward Salary needed and Take-home needed only) or `goal-cost` (counts everywhere). |
| `ref_id` | TEXT | The change's id or the goal's id. |
| `position` | INTEGER | Order in the list. The ladder and Check a salary walk the rows in this order. |
| `is_on` | INTEGER 0/1 | 1: switched on. 0: off, and counted nowhere. |

### `what_if_settings`

A what-if's own salary and additional salary. A row here is what makes a scenario a what-if.

- **Key**: `scenario_id`.
- **Links**: foreign key to `scenarios`, cascading. While the what-if is on, it takes the place of the `salary_current` and `salary_additional` settings.
- **Written by**: **New what-if** (an empty row), the salary card on **What if**, and `skl what-if add` (empty salary).
- **Read by**: `src/domain/what-if.ts` (`assumptionsUnder`, `applyWhatIfs` and related functions).

| Column | Type | Meaning |
| --- | --- | --- |
| `scenario_id` | TEXT, key | The what-if. |
| `salary_gross_annual_cents` | INTEGER | Yearly gross salary in cents. Empty means use Settings, Salary. A bonus is never counted. |
| `salary_from_period` | TEXT | Month the salary starts, `YYYY-MM`. Empty means the current salary's start month. |
| `additional_kind` | TEXT | Empty: use the additional salary in Settings, Salary. `none`: no additional salary while on. `w2`: a W-2 salary, yearly gross. `monthly`: a flat amount a month. |
| `additional_amount_cents` | INTEGER | For `w2`: yearly gross in cents. For `monthly`: the amount a month. Otherwise empty. |
| `additional_from_period` | TEXT | Month it starts, `YYYY-MM`. Empty for empty or `none`. |

### `wishlist_items`

The Wish List: one-time things to buy, in order. Nothing on it reaches the Budget, the Forecast or the top bar.

- **Key**: `id`. The screen makes `wish-<number>-<random>`; `skl wishlist add "<name>"` makes one from the name.
- **Links**: none.
- **Written by**: **Add item**, drag to reorder and **Delete** on **Goals, Wish List**; `skl wishlist add "<name>" <dollars> [--priority N]`, and the file form `skl wishlist add <id> <name> <dollars>`.
- **Read by**: the Wish List and its total on Goals; `skl wishlist list`.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | TEXT, key | The item's id. |
| `name` | TEXT | What it is. |
| `cost_cents` | INTEGER | Its cost in cents. The screen and `skl wishlist add "<name>"` require more than zero. |
| `kind` | TEXT | Always `wish`, the default. Unclear: a second value, `planned`, exists in the code's types but is never written, and nothing reads this column. |
| `target_date` | TEXT | Unclear: always empty, never read. |
| `priority` | INTEGER | Order: 1 is the top wish. Reordering renumbers from 1; a new item goes last. The file form of `skl wishlist add` defaults to 0. |
| `planning_category` | TEXT | Unclear: always empty, never read. |

### `yearly_bill_events`

Answers about one due date of a yearly bill: which payment it was, or that it was paid, still due, or gone. Rows are only added.

- **Key**: `id`.
- **Links**: `bill_id` is a foreign key to `yearly_bills` (not cascading); `source_transaction_id` points softly at `transactions`.
- **Written by**: **Pick the payment**, **Tick as paid**, **Accept the new amount** and the still-due and gone answers on **Recurring: Yearly** (`recordEvent`). Each adds a `change_log` row.
- **Read by**: `projectYearlyCosts` in `src/domain/yearly-costs.ts`, where an answer overrides the app's own matching.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `bill_id` | INTEGER | The bill. |
| `obligation_year` | INTEGER | The year of the due date, such as 2026. |
| `due_month` | TEXT | The due month, `YYYY-MM`. |
| `kind` | TEXT | `picked` (this bank charge is the payment), `ticked` (paid, marked by hand), `still-exists` (keep it open past the 3-month late window), `gone` (no more due dates from here; the bill is archived) or `told-new-amount` (plan with the amount actually paid from the next open year). |
| `source_transaction_id` | TEXT | For `picked`: the payment. Otherwise empty. |
| `created_at` | TEXT | Timestamp of the answer. For `ticked`, charges after it no longer match that date. |

### `yearly_bill_shares`

The monthly part of a yearly bill taken out of its budget line for one budget year (**Take it out of the line**), so the bill is not counted twice.

- **Key**: `bill_id` and `plan_id`.
- **Links**: `bill_id` is a foreign key to `yearly_bills` (not cascading); `plan_id` is a foreign key to `plans`, cascading.
- **Written by**: adding a bill with **Take it out of the line**, and changing a bill's line (`setShares`); all shares on a line are refitted together, and the app refuses if the line has too little room. Removing a bill drops its shares for open plans. Each change adds a `change_log` row. Unclear: no code adds shares to a plan made after the bill was added.
- **Read by**: `getBudgetLines` and the budget change service, which subtract them from the stored line amounts; see [Easy to get wrong](#easy-to-get-wrong).

| Column | Type | Meaning |
| --- | --- | --- |
| `bill_id` | INTEGER | The bill. |
| `plan_id` | TEXT | The budget year. |
| `planning_category` | TEXT | The line it was taken out of. |
| `cents` | INTEGER | The share a month, in cents (the one money column whose name does not end in `_cents`): about a twelfth of the bill's yearly amount, nudged by a cent so a line's shares add up to the twelfth of their total. |
| `created_at` | TEXT | Timestamp of the save. |
| `yearly_cents` | INTEGER | The yearly amount the share was worked from, in cents (added by migration 0202). Empty on rows saved before that; the app then reads the bill's yearly amount from its first `change_log` record. |

### `yearly_bill_terms`

A yearly bill's line, amount and due months, by the first year they apply, so a change can start next year without rewriting the past.

- **Key**: `bill_id` and `from_year`.
- **Links**: `bill_id` is a foreign key to `yearly_bills` (not cascading).
- **Written by**: adding or editing a bill, and **Accept the new amount** (`setTerms`, which also removes later terms and copies the latest onto the bill). Each change adds a `change_log` row.
- **Read by**: `projectYearlyCosts`.

| Column | Type | Meaning |
| --- | --- | --- |
| `bill_id` | INTEGER | The bill. |
| `from_year` | INTEGER | First year these terms apply, such as 2027. |
| `planning_category` | TEXT | The line. |
| `amount_cents` | INTEGER | Amount each time it is due, in cents. Empty means not known yet. |
| `months` | TEXT | JSON list of due months, such as `["04","10"]`. An empty list means none due from that year. |
| `created_at` | TEXT | Timestamp of the last save. A payment learned later changes the amount only if it is dated after this. |

### `yearly_bills`

Bills due once or a few times a year, such as car insurance. The app plans for them in their months and marks them paid when it matches a payment by the payee's name.

- **Key**: `id`.
- **Links**: `yearly_bill_events`, `yearly_bill_shares` and `yearly_bill_terms` point here with foreign keys. `payee_key` is a merchant key; `account_id` points softly at `accounts`; `planning_category` names a line.
- **Written by**: **Add a yearly bill**, its edit and remove, **Add** on **Suggestions from your history**, and a `gone` answer, on **Recurring: Yearly** (`yearlyCostsService`). Each change adds a `change_log` row. No `skl` command.
- **Read by**: `projectYearlyCosts`, which places bills as big months; bill payments are also left out of spending averages and budget suggestions.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | INTEGER, key | Row number. |
| `planning_category` | TEXT | The spending line (not Charity). A copy of the latest terms. |
| `label` | TEXT | The bill's name, such as `Car insurance`. |
| `payee_key` | TEXT | Who it is paid to, lower-cased and trimmed, matched against the shown merchant name. |
| `account_id` | TEXT | The account it is paid from, or empty for any counted account. |
| `amount_cents` | INTEGER | Amount each time it is due, in cents. Empty means not known yet. The yearly amount is this times the number of due months. A copy of the latest terms. |
| `months` | TEXT | JSON list of due months, such as `["04","10"]`. A copy of the latest terms. |
| `first_due` | TEXT | The first month it is due, as `YYYY-MM`, when it was added before its first payment with **Add a recurring charge**. Empty means every year from the one it was added in. |
| `created_at` | TEXT | Timestamp it was added; its year is the first year it is due, unless `first_due` names a month. |
| `archived_at` | TEXT | Timestamp it was removed or marked gone. Empty while active. |

## Settings keys

Every key the code reads or writes in `app_settings`. "Empty" means the key is missing or holds an empty string. Values are text; JSON values are shown in their shape. Mortgage rates and the browser's own remembered choices (such as the theme cache `finance_theme`) are not stored here.

| Key | Value | Meaning | Set by | Read by |
| --- | --- | --- | --- | --- |
| `household` | JSON `{"youName": text up to 40, "partnerName": text up to 40 or null}` | The household's names. Empty: the interview asks. | Interview Household step; Settings, Household | Every screen that shows owners; `skl` (account names) |
| `include_partner_accounts` | `true` or `false` | Whether a partner's own accounts count. Empty means `true`. | Settings, Household and Accounts | Account lists for figures, the budget seed, snapshots, `skl` |
| `setup_progress` | JSON: each step (`features`, `household`, `pay`, `tax`, `charity`, `holidays`, `banks`, `accounts`, `filing`) set to `done` or `skipped`, plus `finishedAt` (timestamp) | How far the interview has got. | The interview | The interview; Settings, Household (Still to set up); `skl` refusals |
| `starter_filing` | `standard-rules`, `categories-only` or `checklist` | The interview's How to start filing choice. Empty: not asked yet; finishing the interview sets `categories-only`. | Interview Filing step | The interview |
| `starter_pack` | A starter pack id, such as `standard-us-household` | The starter pack applied last, at setup or with `skl pack apply`. Empty: none applied since this version. | Interview Filing step (Starting set); `skl pack apply` | Nothing yet |
| `household_features` | JSON `{"partner", "charityPot", "holidays", "yearlyBills", "taxEstimate"}`, each `true` or `false` | Which in-screen extras are on. Off hides that part of the screens, the interview and `skl help`; its data is kept and no figure changes. Empty, or a missing field: on. Goals and wish list, and What-ifs, are switched by hiding their pages in `page_layout`. `charityPot` is the extra the screens call Set-aside pot (charity and the HSA); `skl features` still names it Charity pot. | Interview What do you want to use? step; Settings, Pages and layout (Features); `skl features on\|off` | The sidebar, Dashboard, the interview, Help, `skl help` |
| `page_layout` | JSON `{"hidden": [page ids], "order": {"record", "plan" or "model": [page ids]}}` | Pages hidden from the sidebar and Help, and the page order inside each sidebar group. Dashboard, Settings and Help cannot be hidden; a page never moves to another group. A page not named keeps its usual place at the end of its group. Hiding keeps the page's data, and a direct link still opens it. Empty: every page shown, in the standard order. | Settings, Pages and layout; the What do you want to use? step; `skl pages` and `skl features` | The sidebar, Help, the Dashboard, first steps |
| `dashboard_layout` | JSON `{"hidden": [card ids], "shownAnyway": [card ids], "sections": [section ids], "cards": {section id: [card ids]}}` | Dashboard cards hidden, cards shown although their page is hidden, the order of the sections, and the order of cards inside a section. The month bar cannot be hidden and a card never moves to another section. Empty: every card, in the standard order. | The Dashboard's Customize; `skl dashboard` | The Dashboard |
| `first_steps` | JSON `{"enabled", "dismissed", "layoutOpened", "accountsStep"}`: the first three `true` or `false`; `accountsStep` `true`, `false` or null | The first steps card: whether it is switched on, dismissed, whether Settings, Pages and layout has been opened (step 5), and whether the bank-or-account step is on the list (null: not decided yet). Each step's tick is worked out from the data, not stored. Empty: off, so a household that finished setup before this version never sees it unless it is switched on. | The setup interview (switches it on for a new household); the card's dismiss; Settings, Guide; `skl first-steps show\|hide` | The Dashboard; `skl first-steps` |
| `launch_browser` | JSON `{"browser": "edge", "chrome" or "default", "profile": text or null}` | Unclear: a route saves and returns it, but no screen sets it and nothing that opens the browser reads it. | No screen | Nothing |
| `tax_filing_status` | `single`, `mfj` (married filing jointly) or `hoh` (head of household) | Filing status for the tax estimate. Empty: not set up. | Interview Tax step; Settings, Salary | Tax estimate |
| `salary_child_count` | Whole number 0 to 10 | Children claimed for the tax estimate. Empty: not set up. | Interview Tax step; Settings, Salary | Tax estimate |
| `salary_premium_monthly_cents` | Cents, or empty | An older monthly health premium figure, still used when no benefits list or paycheck premium is typed. Cleared when a paycheck premium is typed. | Only a route no screen calls; older data | Salary figures |
| `salary_maaser_rate_bps` | Basis points 0 to 10000 (`500` is 5%), or empty | A percent charity pot's rate. | Interview Set-aside pot step; Settings, Salary, Charity | Charity pot, salary figures |
| `charity_pot` | JSON `{"on", "name" (up to 40), "kind": "percent", "monthly" or "yearly", "fixedCents" (null for percent), "fixedFrom" (YYYY-MM or null), "counts": {"me", "partner", "joint"}}` | The charity pot. Empty: off. | Interview Set-aside pot step; Settings, Salary, Charity | Charity pot, Budget, the top bar; whether the pot account mark counts |
| `maaser_floor_cents` | Cents, 0 or more | The least the pot's account keeps; what can be given is the balance less this. Empty: 0. | Settings, Accounts and Charity; `skl pot floor <dollars>` | Charity pot |
| `salary_current` | JSON `{"kind": "gross", "grossAnnualCents", "fromPeriod"}` or `{"kind": "take-home", "monthlyCents", "fromPeriod"}` | Current salary: yearly base salary, or monthly pay into the bank, from a month. Empty: none. | Interview Pay step; Settings, Salary | Forecast, What if, Budget (Paychecks) |
| `salary_additional` | JSON `{"kind": "w2", "grossAnnualCents", "fromPeriod"}` or `{"kind": "monthly", "monthlyCents", "fromPeriod"}` | Additional salary. Empty: none. A what-if can override it. | Settings, Salary | Forecast, What if |
| `salary_firm_taxes` | JSON `{"federalAnnualCents": cents or null, "payrollAnnualCents": cents or null}` | Yearly tax figures typed in place of the estimate (older form). Empty: estimated. | Settings, Salary | Salary figures |
| `salary_pay_schedule` | `weekly`, `every-two-weeks`, `twice-a-month` or `monthly` | How often you are paid. | Interview Pay step; Settings, Salary | Paycheck figures |
| `salary_paycheck_figures` | JSON `{"federalCents", "payrollCents", "premiumCents" (each cents or null), "otherTaxesCents" (optional)}` | Figures from one pay stub. Empty: none. | Settings, Salary | Salary figures |
| `salary_benefits` | JSON list (up to 30) of `{"name", "amountCents", "every": "paycheck" or "month", "beforeTax"}` | Benefits paid from pay. Empty: no list. | Settings, Salary | Salary figures |
| `last_seed_at` | Timestamp | Last time the budget was set up or reviewed (Set up budget applied). The Dashboard asks for a review after 90 days. | Set up budget, the next year's Start budget button (such as Start 2027 budget), the budget seed | Dashboard |
| `last_seed_window_months` | Whole number | How many past months the last budget seed averaged. | The budget seed | Dashboard |
| `lifestyle_groups` | JSON list of `{"id": number 1 or more, "name": up to 40, "categories": [line names]}` | Groups of lines for a grouped view. Empty: the starter groups. | The lifestyle groups card | The same card |
| `starter_category_renames_v1` | JSON `{"skipped": [{"from", "to"}], "pendingNotes": [{"id", "text"}]}` | Record that the one-time rename of the starter lines (`Gas` to `Gasoline`, `Gas & Electric` to `Utilities`) has run. A pair is skipped whole, with a note in Notes, when its new name already exists anywhere, so no two lines are ever combined; the bank's own wording (a transaction's category, what a rule files it under, what an adjustment matches and where it sends a row, the filing log) is never rewritten, and `category_mappings` gains `Gas` to `Gasoline` and `Gas & Electric` to `Utilities` so later imports file under the new lines. Notes wait here until a plan exists. | App start-up (`applyStarterCategoryRenames`) | The same function, to place waiting notes |
| `show_guide_lines` | `true` or `false` | Whether screens show the "This page answers" line. Empty: `false` (hidden until turned on). | Settings, Guide | Every screen |
| `ui_theme` | `light`, `dark` or `system` | Light or dark colors; anything else reads as `system` (Match my computer). | Settings, Appearance | Every screen |
| `merchant_zelle_memo_names` | `true` or `false` | Show names from Zelle payment notes. Empty: `false`. | Settings, Merchants | Reports, Transactions, merchant pages, yearly bills |
| `bank_grace_days` | JSON object: bank name (lower case) to days 1 to 90 | How long a bank may go without new data before it is flagged. Empty: none set. | Settings, Bank connection | Bank warnings |
| `holiday_us_national` | `true` or `false` | Whether the built-in US national holidays are on. Empty: off. | Interview Holidays step; Recurring: Yearly, Holiday calendars | Holiday picker and raise placement |
| `backup_copy_folder` | A full folder path (drive letter, network share, or starting with `/`), up to 500 characters | **Also copy backups to**. Empty: no second copy. | Settings, Backups | The daily backup; Settings, Backups |
| `history_missed_at` | Timestamp | When a change last could not be recorded in History; History says so above its lines. Nothing clears it. Empty: every change was recorded. | The history recorder (`server/history/recorder.ts`) | Settings, History |
| `backup_copy_status` | JSON `{"folder", "day" (YYYY-MM-DD), "error" (text or null)}` | Whether the last second copy worked. | The daily backup | Settings, Backups |
| `sample_data` | `true` | Marks a sample database; `skl` in the sample window refuses any other. | Sample build | The server; `skl` sample mode |
| `sample_walkthrough` | `true` | Marks the walk-through sample; only it may load the sample bank. | Sample build | The server (`GET /api/instance`) |
| `sample_build` | Random id | Changes on every sample build, so an open page notices a rebuilt sample. | Sample build | The server |

## Unclear and unused items

Collected from the sections above.

**Whole tables no longer used or never read**

1. `sync_runs`: never written or read.
2. `what_if_goal_picks`: never written or read; only deleted with a what-if.
3. `holdings`: written by the sync, never read.
4. `scenario_expense_deltas`, `scenario_income_steps`, `scenario_line_overrides`: from retired screens; only rewritten unchanged when a what-if is renamed, and have no effect on what-ifs.
5. `budget_notes` and `data_quality_flags`: read on Notes but never written by the running app (one-time import only).

**Columns never written, never read, or with no effect**

1. `accounts.currency`, `accounts.is_owned`, `accounts.available_balance_cents`: stored, not used in any figure.
2. `accounts.conn_id`: never written.
3. `accounts.type_source` value `guess`: never written.
4. `transactions.source_updated_at`, `first_seen_at`, `last_seen_at`, `sync_version`: never read.
5. `categorization_rules.created_at`: never read.
6. `category_settings.pinned`: no longer used.
7. `goal_account_links.updated_at`, `scenario_line_overrides.updated_at`: never read.
8. `scenarios.is_default`, `income_tier_id`, `income_mode`: no effect.
9. `wishlist_items.kind`, `target_date`, `planning_category`: always the default or empty, never read.

**Unclear meanings and behavior**

1. Whether cascading deletes run: two code comments disagree (see [Links between tables](#links-between-tables)).
2. `budget_notes.monthly_cents`: sign not settled.
3. `holiday_calendars.on`: raises tied to an imported calendar are placed whether or not it is on.
4. `yearly_bill_shares`: no code adds shares to a plan made after the bill.
5. `budget_changes` rows with reason `goal` stay after their goal is deleted.
6. `launch_browser` setting: saved by a route, used by nothing.
7. Routes that write but have no screen or command calling them: `POST /api/account-balances`, `POST` and `DELETE /api/transaction-adjustments`, `POST /api/category-settings` and its `pinned` route, `POST /api/bootstrap-mappings`, `POST /api/plans/:id/seed-budget`, `POST` and `DELETE /api/budget-lines`, `POST /api/settings/salary`, `PUT /api/settings/starter-filing`, `PUT /api/settings/launch-browser`.
8. The snapshot written after a sync prepares transactions without category mappings, and the budget seed does not turn the pot account mark off when the charity pot is off, so in those two places a few rows can be classed differently from the screens.
9. `starter_pack` setting: saved when a pack is applied, read by nothing yet.
