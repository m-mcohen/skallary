# Entity relationship diagram

Skallary keeps everything in one SQLite file. This page shows how its 51 tables link to each other. For what every column means, and which figures are easy to get wrong, see the [data dictionary](data-dictionary.md); each table name below links to its entry there.

## Contents

1. [How to read the diagrams](#how-to-read-the-diagrams)
2. [How a transaction becomes a figure](#how-a-transaction-becomes-a-figure)
3. [Overview](#overview)
4. [Bank data and filing](#bank-data-and-filing)
5. [The budget](#the-budget)
6. [Yearly bills, raises and holidays](#yearly-bills-raises-and-holidays)
7. [Goals, wish list and what-ifs](#goals-wish-list-and-what-ifs)
8. [Set-aside pots](#set-aside-pots)
9. [Settings, housekeeping and retired tables](#settings-housekeeping-and-retired-tables)

## How to read the diagrams

| Mark | Meaning |
| --- | --- |
| Solid line | A real foreign key: the database enforces the link. |
| Dotted line | A soft reference: the code matches values, and the database does not check them. It can point at a row that no longer exists. |
| Line label | The column in the child table that holds the link. |
| `\|\|` at an end | Exactly one. |
| `o\|` at an end | None or one. |
| `o{` at an end | None or many. |
| PK, FK | The table's key columns; a column that points at another table. |
| Box with no columns | A table drawn in full in another section. |

The boxes show keys, links and a few columns that say what the table is for. Every table's full column list is in the data dictionary.

Three conventions apply everywhere:

1. **Money** is a whole number of cents in an INTEGER column: 1234 is $12.34. Transaction amounts are signed (negative is money out); budget, goal and bill amounts are positive.
2. **Dates** are text: `YYYY-MM-DD` for a day, `YYYY-MM` for a month.
3. **Budget lines have no table.** A line is its name, such as `Groceries`, stored as text in every `planning_category` column. Those columns are labeled "budget line" in the boxes and are not drawn as links.

## How a transaction becomes a figure

Nothing on a screen is stored as a total. Each time a screen asks, the app reads the raw rows and works the figure out (`prepareTransactions` in `src/domain/pipeline.ts`):

1. Read `transactions`, leaving out retired rows (`is_deleted = 1`).
2. Apply `categorization_rules`, in priority order: fill a missing category, mark a transfer, or leave the row out.
3. Pair transfers between accounts (equal and opposite amounts within 3 days), and sort out saving into savings accounts.
4. Apply `transaction_adjustments`, the corrections made to single transactions.
5. Roll each row's category up to a budget line through `category_mappings`.
6. Total by month and line, leaving out transfers and accounts that do not count (`accounts.include_in_spend`, and a partner's accounts when that setting is off).
7. Compare the totals with the budget: `budget_lines` for the year, with `budget_changes` and `budget_big_months` on top, less `yearly_bill_shares`.

The full rules are in [How the figures are derived](data-dictionary.md#how-the-figures-are-derived).

## Overview

The main tables only, without columns. Each section below draws one area in full.

```mermaid
erDiagram
    accounts ||--o{ goal_account_links : "account_id"
    accounts ||..o{ transactions : "account_id"
    accounts ||..o{ categorization_rules : "account_id"
    accounts ||..o{ yearly_bills : "account_id"
    category_mappings ||..o{ transactions : "source_category"
    transactions ||..o{ transaction_adjustments : "source_transaction_id"
    plans ||--o{ budget_lines : "plan_id"
    plans ||--o{ budget_changes : "plan_id"
    plans ||--o{ yearly_bill_shares : "plan_id"
    plans ||--o{ scenarios : "plan_id"
    yearly_bills ||--o{ yearly_bill_shares : "bill_id"
    goals ||--o{ goal_account_links : "goal_id"
    goals ||..o{ budget_changes : "goal_id"
    goals ||..o{ what_if_rows : "ref_id"
    scenarios ||--o{ what_if_changes : "scenario_id"
    scenarios ||--o{ what_if_rows : "scenario_id"
    what_if_changes ||..o{ what_if_rows : "ref_id"
```

## Bank data and filing

Accounts, and the transactions the bank sent. Rules, mappings and corrections file the transactions when the data is read; the transaction rows themselves are never rewritten.

```mermaid
erDiagram
    accounts {
        text id PK
        text type
        text owner
        integer include_in_spend
    }
    account_balances {
        text account_id PK, FK
    }
    account_balance_readings {
        text account_id PK, FK
        text recorded_on PK
    }
    holdings {
        text account_id FK
    }
    transactions {
        text source_transaction_id PK
        text account_id FK
        text source_category FK
        text date
        integer amount_cents
        text merchant
    }
    transaction_notes {
        text source_transaction_id PK, FK
    }
    transaction_adjustments {
        integer id PK
        text source_transaction_id FK
        text match_kind
        text action
        text to_category
    }
    maaser_marks {
        text source_transaction_id PK, FK
    }
    category_mappings {
        text source_category PK
        text planning_category "budget line"
    }
    categorization_rules {
        integer id PK
        text account_id FK
        integer priority
        text action
        text to_category
    }
    categorization_log {
        integer id PK
        text source_transaction_id FK
        integer rule_id FK
        integer adjustment_id FK
        text recurring_payee_key FK
    }
    recurring_choices {
        text payee_key PK
        text account_id PK, FK
        integer amount_cents PK
    }
    merchant_renames {
        text source_key PK
    }
    merchant_suggestion_dismissals {
        text id PK
    }
    goal_account_links {
    }
    yearly_bill_events {
    }
    yearly_bills {
    }
    accounts ||--o| account_balances : "account_id"
    accounts ||--o{ account_balance_readings : "account_id"
    accounts ||--o{ goal_account_links : "account_id"
    accounts ||..o{ transactions : "account_id"
    accounts ||..o{ holdings : "account_id"
    accounts ||..o{ categorization_rules : "account_id"
    accounts ||..o{ recurring_choices : "account_id"
    accounts ||..o{ yearly_bills : "account_id"
    category_mappings ||..o{ transactions : "source_category"
    transactions ||..o| transaction_notes : "source_transaction_id"
    transactions ||..o| maaser_marks : "source_transaction_id"
    transactions ||..o{ transaction_adjustments : "source_transaction_id"
    transactions ||..o{ categorization_log : "source_transaction_id"
    transactions ||..o{ yearly_bill_events : "source_transaction_id"
    categorization_rules ||..o{ categorization_log : "rule_id"
    transaction_adjustments ||..o{ categorization_log : "adjustment_id"
    recurring_choices ||..o{ categorization_log : "recurring_payee_key"
```

| Table | What it holds |
| --- | --- |
| [`accounts`](data-dictionary.md#accounts) | One row per bank account, card, loan or investment account, with the switches that decide how it counts. |
| [`account_balances`](data-dictionary.md#account_balances) | The current balance of each account. |
| [`account_balance_readings`](data-dictionary.md#account_balance_readings) | A history of balances: one reading per account per day. |
| [`holdings`](data-dictionary.md#holdings) | Investment positions (one row per security) that the bank feed reported for an account. |
| [`transactions`](data-dictionary.md#transactions) | Every transaction as the bank feed or import sent it. |
| [`transaction_notes`](data-dictionary.md#transaction_notes) | A note on a single transaction. |
| [`transaction_adjustments`](data-dictionary.md#transaction_adjustments) | Corrections to single transactions: treat as a transfer, leave out, or file under another category. |
| [`maaser_marks`](data-dictionary.md#maaser_marks) | Marks on single transactions for the charity pot's ledger (maaser is the code's word for the pot). |
| [`category_mappings`](data-dictionary.md#category_mappings) | Which budget line each incoming category rolls up into. |
| [`categorization_rules`](data-dictionary.md#categorization_rules) | Rules that file transactions: give a category to rows that have none, or treat matches as transfers, or leave them out. |
| [`categorization_log`](data-dictionary.md#categorization_log) | One row per filing made with the category picker, so it can be undone and listed under **Recent categorizations**. |
| [`recurring_choices`](data-dictionary.md#recurring_choices) | Corrections to recurring-charge detection: **Not recurring** hides a series, and **Mark as recurring** makes one at a chosen cadence. |
| [`merchant_renames`](data-dictionary.md#merchant_renames) | Names to show in place of a bank's merchant names. |
| [`merchant_suggestion_dismissals`](data-dictionary.md#merchant_suggestion_dismissals) | Suggested merchant merges that were dismissed, so they are not offered again. |

## The budget

A budget year is a row in `plans`. Its lines, dated changes, big months, notes and checks hang off it, and are deleted with it.

```mermaid
erDiagram
    plans {
        text id PK
        text name
        text start_date
        text end_date
    }
    budget_lines {
        integer id PK
        text plan_id FK
        text planning_category "budget line"
        text period
        integer amount_cents
    }
    budget_changes {
        integer id PK
        text plan_id FK
        text goal_id FK
        text planning_category "budget line"
        text from_month
        integer amount_cents
    }
    budget_big_months {
        integer id PK
        text plan_id FK
        text planning_category "budget line"
        text month
        integer amount_cents
    }
    budget_month_notes {
        text plan_id PK, FK
        text planning_category PK "budget line"
        text month PK
    }
    budget_notes {
        text id PK
        text plan_id FK
    }
    category_settings {
        text planning_category PK "budget line"
    }
    data_quality_flags {
        text id PK
        text plan_id FK
    }
    snapshot_history {
        text id PK
        text plan_id FK
    }
    goals {
    }
    scenarios {
    }
    yearly_bill_shares {
    }
    plans ||--o{ budget_lines : "plan_id"
    plans ||--o{ budget_changes : "plan_id"
    plans ||--o{ budget_big_months : "plan_id"
    plans ||--o{ budget_month_notes : "plan_id"
    plans ||--o{ budget_notes : "plan_id"
    plans ||--o{ data_quality_flags : "plan_id"
    plans ||--o{ snapshot_history : "plan_id"
    plans ||--o{ yearly_bill_shares : "plan_id"
    plans ||--o{ scenarios : "plan_id"
    goals ||..o{ budget_changes : "goal_id"
```

| Table | What it holds |
| --- | --- |
| [`plans`](data-dictionary.md#plans) | Budget years. |
| [`budget_lines`](data-dictionary.md#budget_lines) | The budget: one amount per line per year, and any one-month amounts. |
| [`budget_changes`](data-dictionary.md#budget_changes) | Dated changes to a budget line ("from this month on, 450 a month") and goal costs that started. |
| [`budget_big_months`](data-dictionary.md#budget_big_months) | A one-off extra amount on a spending line in one month, such as a trip, without raising the line's usual amount. |
| [`budget_month_notes`](data-dictionary.md#budget_month_notes) | A note on one budget line for one month, shown in the line's panel. |
| [`budget_notes`](data-dictionary.md#budget_notes) | Decisions and spending cuts carried over from a budget log kept before the app, shown on **Notes**. |
| [`category_settings`](data-dictionary.md#category_settings) | Per-line settings: whether a line is a fixed cost. |
| [`data_quality_flags`](data-dictionary.md#data_quality_flags) | Problems with the data carried over from the budget log kept before the app, and how each was resolved, shown on **Notes**. |
| [`snapshot_history`](data-dictionary.md#snapshot_history) | Readings of Drawable and average monthly spending at points in time, shown as snapshots on **Notes**. |

## Yearly bills, raises and holidays

A yearly bill plans a once-a-year cost in its due months, and `yearly_bill_shares` takes its monthly part out of the budget line so it is not counted twice. A raise adds money to a line in certain months, which can follow a holiday from an imported calendar. An expected charge is the monthly counterpart for a charge not paid yet: Recurring: Monthly counts it as due until a payment for it comes in.

```mermaid
erDiagram
    yearly_bills {
        integer id PK
        text account_id FK
        text planning_category "budget line"
        text payee_key
        integer amount_cents
        text months
    }
    yearly_bill_terms {
        integer bill_id PK, FK
        integer from_year PK
        integer amount_cents
        text months
        text planning_category "budget line"
    }
    yearly_bill_shares {
        integer bill_id PK, FK
        text plan_id PK, FK
        integer cents
        text planning_category "budget line"
    }
    yearly_bill_events {
        integer id PK
        integer bill_id FK
        text source_transaction_id FK
    }
    budget_raises {
        integer id PK
        text calendar_id FK
        text holiday_key FK
        text planning_category "budget line"
        integer amount_cents
    }
    holiday_calendars {
        text id PK
    }
    expected_charges {
        integer id PK
        text account_id FK
        text planning_category "budget line"
        integer amount_cents
        integer day_of_month
        text start_month
    }
    holidays {
        text calendar_id PK, FK
        text key PK
        text start_date PK
    }
    accounts {
    }
    plans {
    }
    transactions {
    }
    accounts ||..o{ yearly_bills : "account_id"
    accounts ||..o{ expected_charges : "account_id"
    transactions ||..o{ yearly_bill_events : "source_transaction_id"
    plans ||--o{ yearly_bill_shares : "plan_id"
    yearly_bills ||--o{ yearly_bill_events : "bill_id"
    yearly_bills ||--o{ yearly_bill_shares : "bill_id"
    yearly_bills ||--o{ yearly_bill_terms : "bill_id"
    holiday_calendars ||--o{ holidays : "calendar_id"
    holiday_calendars ||..o{ budget_raises : "calendar_id"
    holidays ||..o{ budget_raises : "holiday_key"
```

| Table | What it holds |
| --- | --- |
| [`yearly_bills`](data-dictionary.md#yearly_bills) | Bills due once or a few times a year, such as car insurance. |
| [`yearly_bill_terms`](data-dictionary.md#yearly_bill_terms) | A yearly bill's line, amount and due months, by the first year they apply, so a change can start next year without rewriting the past. |
| [`yearly_bill_shares`](data-dictionary.md#yearly_bill_shares) | The monthly part of a yearly bill taken out of its budget line for one budget year (**Take it out of the line**), so the bill is not counted twice. |
| [`yearly_bill_events`](data-dictionary.md#yearly_bill_events) | Answers about one due date of a yearly bill: which payment it was, or that it was paid, still due, or gone. |
| [`budget_raises`](data-dictionary.md#budget_raises) | Extra money a spending line needs in certain months: once, every year in a month, or in a holiday's month. |
| [`holiday_calendars`](data-dictionary.md#holiday_calendars) | Holiday calendars imported from `.ics` files. |
| [`holidays`](data-dictionary.md#holidays) | The holidays from imported calendars, one row per holiday per year. |
| [`expected_charges`](data-dictionary.md#expected_charges) | Monthly charges the household expects but has not paid yet, added under **Add a recurring charge**. |

## Goals, wish list and what-ifs

Goals draw on account balances. A what-if is a row in `scenarios` that has a `what_if_settings` row; its changes and its ordered list of rows are deleted with it. The wish list stands alone.

```mermaid
erDiagram
    goals {
        text id PK
        text name
        integer target_amount_cents
        text target_date
    }
    goal_account_links {
        text goal_id PK, FK
        text account_id PK, FK
        text mode
        integer amount_cents
    }
    wishlist_items {
        text id PK
        text name
        integer cost_cents
        text planning_category "budget line"
    }
    scenarios {
        text id PK
        text plan_id FK
    }
    what_if_settings {
        text scenario_id PK, FK
    }
    what_if_changes {
        text scenario_id PK, FK
        text id PK
        text kind
        text planning_category "budget line"
    }
    what_if_rows {
        text scenario_id PK, FK
        text kind PK
        text ref_id PK, FK
    }
    accounts {
    }
    budget_changes {
    }
    plans {
    }
    accounts ||--o{ goal_account_links : "account_id"
    plans ||--o{ scenarios : "plan_id"
    goals ||--o{ goal_account_links : "goal_id"
    goals ||..o{ budget_changes : "goal_id"
    goals ||..o{ what_if_rows : "ref_id"
    scenarios ||--o{ what_if_changes : "scenario_id"
    scenarios ||--o{ what_if_rows : "scenario_id"
    scenarios ||--o| what_if_settings : "scenario_id"
    what_if_changes ||..o{ what_if_rows : "ref_id"
```

| Table | What it holds |
| --- | --- |
| [`goals`](data-dictionary.md#goals) | Savings goals: a target, a date, the accounts that fund it, and optionally a monthly cost that starts once it is reached (such as a mortgage). |
| [`goal_account_links`](data-dictionary.md#goal_account_links) | Which accounts fund which goal: an account's entire balance, or a fixed amount of it. |
| [`wishlist_items`](data-dictionary.md#wishlist_items) | The Wish List: one-time things to buy, in order. |
| [`scenarios`](data-dictionary.md#scenarios) | Named scenarios on a budget year. |
| [`what_if_settings`](data-dictionary.md#what_if_settings) | A what-if's own salary and additional salary. |
| [`what_if_changes`](data-dictionary.md#what_if_changes) | The changes inside one what-if: add a cost, change or cut a line, a car or mortgage loan, or a one-time cost. |
| [`what_if_rows`](data-dictionary.md#what_if_rows) | A what-if's one ordered list, with a switch on each row: each change, each goal's saving, and each goal's ongoing cost. |

## Set-aside pots

The HSA is stored in `pots` and the three tables that hang off it. The charity pot keeps its own stored form (the `charity_pot` setting, `accounts.maaser_pot` and `maaser_marks`, drawn under bank data) and is not stored here.

```mermaid
erDiagram
    pots {
        text id PK
        text kind
        text name
        integer on
        text start_month
    }
    pot_accounts {
        text pot_id PK,FK
        text account_id PK
        integer current
    }
    pot_year_limits {
        text pot_id PK,FK
        integer year PK
        integer limit_cents
    }
    pot_marks {
        text pot_id PK,FK
        text source_transaction_id PK
        text kind
    }
    accounts {
    }
    transactions {
    }
    pots ||--o{ pot_accounts : "pot_id"
    pots ||--o{ pot_year_limits : "pot_id"
    pots ||--o{ pot_marks : "pot_id"
    accounts ||..o{ pot_accounts : "account_id"
    transactions ||..o| pot_marks : "source_transaction_id"
```

| Table | What it holds |
| --- | --- |
| [`pots`](data-dictionary.md#pots) | The HSA's settings: its name, whether it is on, and the month its running totals start. |
| [`pot_accounts`](data-dictionary.md#pot_accounts) | Every account that is or was the HSA's; the one in use now is marked current. |
| [`pot_year_limits`](data-dictionary.md#pot_year_limits) | The HSA's yearly limit, typed for each year. |
| [`pot_marks`](data-dictionary.md#pot_marks) | Marks on single transactions that leave them out of the HSA's ledger. |

## Settings, housekeeping and retired tables

These tables have no diagram: they stand alone, or belong to screens that were retired.

| Table | What it holds |
| --- | --- |
| [`app_settings`](data-dictionary.md#app_settings) | The app's own settings as key and value pairs. |
| [`change_log`](data-dictionary.md#change_log) | An audit trail of changes to budget lines, dated changes, big months, month notes, yearly bills, raises and holiday calendars. |
| [`history`](data-dictionary.md#history) | The change history: who did what, and when. |
| [`simplefin_state`](data-dictionary.md#simplefin_state) | The bank connection's state. |
| [`_migrations`](data-dictionary.md#_migrations) | Which migration files have been applied. |
| [`sync_runs`](data-dictionary.md#sync_runs) | No longer used. |
| [`what_if_goal_picks`](data-dictionary.md#what_if_goal_picks) | No longer used. |
| [`scenario_expense_deltas`](data-dictionary.md#scenario_expense_deltas) | Amounts added to or cut from budget lines in a scenario. From a retired screen. |
| [`scenario_income_steps`](data-dictionary.md#scenario_income_steps) | Steps of a scenario's scheduled income: net monthly income from a month until the next step. From a retired screen. |
| [`scenario_line_overrides`](data-dictionary.md#scenario_line_overrides) | A scenario's change to one line: cut to zero or set to an amount, with a note. From a retired screen. |

When a migration adds or changes a table, update the data dictionary first, then this page; `tests/docs/erd.test.ts` fails if a table is missing from the lists here, or a drawn column no longer exists.
