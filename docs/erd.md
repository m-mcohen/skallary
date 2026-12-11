# Entity relationship diagram

How the tables in the app's database relate to each other. The diagrams are drawn from [the data dictionary](data-dictionary.md), which explains every table and column in plain language; read it for what each column means and which figures are easy to get wrong.

## How to read the diagrams

- Each box is a table, listing its columns and their types. **PK** marks the columns that make up its key; **FK** marks a column that points at another table.
- A **solid line** is a real foreign key: the database knows about the link.
- A **dotted line** is a soft reference: the code matches the values, and the database does not check them. A soft reference can point at a row that no longer exists.
- The ends of a line show how many: `||` exactly one, `o|` none or one, `o{` none or many.
- A table that belongs to another area appears as an empty box, so the link is visible. Its columns are in its own area.
- **Budget lines have no table.** A line is its name, such as `Groceries`, stored as text in every `planning_category` column. Those columns are not drawn as links.
- Money is whole cents in INTEGER columns; dates are `YYYY-MM-DD` text. See [Conventions](data-dictionary.md#conventions).

## Contents

1. [Bank data and filing](#bank-data-and-filing)
2. [The budget](#the-budget)
3. [Yearly bills, raises and holidays](#yearly-bills-raises-and-holidays)
4. [Goals, wish list and what-ifs](#goals-wish-list-and-what-ifs)
5. [Settings and housekeeping](#settings-and-housekeeping)

## Bank data and filing

Accounts and the transactions the bank sent, with everything that files or corrects them. Transactions are never rewritten: rules, mappings and corrections are applied each time the data is read.

```mermaid
erDiagram
    accounts {
        text id PK
        text name
        text type
        text institution
        text currency
        integer is_owned
        integer include_in_spend
        text owner
        text type_source
        text conn_id
        integer balance_cents
        integer available_balance_cents
        text balance_date
        integer drawable
        integer archived
        text savings_destination
        integer maaser_pot
    }
    account_balances {
        text account_id PK, FK
        integer balance_cents
        text as_of
    }
    account_balance_readings {
        text account_id PK, FK
        text recorded_on PK
        integer balance_cents
        text as_of
    }
    holdings {
        text account_id FK
        text symbol
        text description
        text shares
        integer cost_basis_cents
        integer market_value_cents
        integer purchase_price_cents
        text currency
        text as_of
    }
    transactions {
        text source_transaction_id PK
        text account_id FK
        text date
        integer amount_cents
        text source_category FK
        text merchant
        integer is_transfer
        text source_updated_at
        text first_seen_at
        text last_seen_at
        integer sync_version
        integer is_deleted
        text description
        text memo
        text payee
        text mcc
        integer pending
        text source
    }
    transaction_notes {
        text source_transaction_id PK, FK
        text note
        text updated_at
    }
    transaction_adjustments {
        integer id PK
        text match_kind
        text source_transaction_id FK
        text match_category
        integer match_amount_cents
        text action
        text note
        text to_category
    }
    maaser_marks {
        text source_transaction_id PK, FK
        text kind
        integer counted_cents
        text updated_at
    }
    category_mappings {
        text source_category PK
        text planning_category
    }
    categorization_rules {
        integer id PK
        integer priority
        text memo_contains
        text payee_contains
        text description_contains
        text mcc
        text account_id FK
        integer amount_cents
        integer amount_min_cents
        integer amount_max_cents
        text action
        text to_category
        text note
        text created_at
    }
    categorization_log {
        integer id PK
        text created_at
        text source_transaction_id FK
        text label
        text from_category
        text to_category
        integer rule_id FK
        integer adjustment_id FK
        text recurring_payee_key FK
        text recurring_account_id
        text prior_recurring_choice_json
        text written_recurring_choice_json
        text undone_at
    }
    recurring_choices {
        text payee_key PK
        text account_id PK, FK
        integer amount_cents PK
        text choice
        text cadence
        text label
        text created_at
    }
    merchant_renames {
        text source_key PK
        text source_name
        text display_name
        text created_at
    }
    merchant_suggestion_dismissals {
        text id PK
        text kind
        text from_name
        text into_name
        text created_at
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

## The budget

A budget year is a row in `plans`. Its lines, one-month changes, big months, notes and checks hang off it, and are deleted with it.

```mermaid
erDiagram
    plans {
        text id PK
        text name
        text start_date
        text end_date
        text created_at
    }
    budget_lines {
        integer id PK
        text plan_id FK
        text planning_category
        text period
        integer amount_cents
        text source
    }
    budget_changes {
        integer id PK
        text plan_id FK
        text planning_category
        text from_month
        integer amount_cents
        text reason
        text goal_id FK
        text created_at
    }
    budget_big_months {
        integer id PK
        text plan_id FK
        text planning_category
        text month
        text label
        integer amount_cents
        text created_at
    }
    budget_month_notes {
        text plan_id PK, FK
        text planning_category PK
        text month PK
        text note
        text updated_at
    }
    budget_notes {
        text id PK
        text plan_id FK
        text kind
        text text
        text status
        integer monthly_cents
        text created_at
    }
    category_settings {
        text planning_category PK
        integer recurring
        text recurring_source
        integer pinned
    }
    data_quality_flags {
        text id PK
        text plan_id FK
        text label
        text detail
        text status
        text resolution
        text created_at
    }
    snapshot_history {
        text id PK
        text plan_id FK
        text as_of
        integer drawable_cents
        integer burn3mo_cents
        integer burn12mo_cents
        text note
        text created_at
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

## Yearly bills, raises and holidays

Yearly bills spread a once-a-year cost across the months of each budget year. Raises are one-time increases to a line, which can follow a holiday from an imported calendar.

```mermaid
erDiagram
    yearly_bills {
        integer id PK
        text planning_category
        text label
        text payee_key
        text account_id FK
        integer amount_cents
        text months
        text created_at
        text archived_at
    }
    yearly_bill_terms {
        integer bill_id PK, FK
        integer from_year PK
        text planning_category
        integer amount_cents
        text months
        text created_at
    }
    yearly_bill_shares {
        integer bill_id PK, FK
        text plan_id PK, FK
        text planning_category
        integer cents
        text created_at
        integer yearly_cents
    }
    yearly_bill_events {
        integer id PK
        integer bill_id FK
        integer obligation_year
        text due_month
        text kind
        text source_transaction_id FK
        text created_at
    }
    budget_raises {
        integer id PK
        text planning_category
        text label
        integer amount_cents
        text when_kind
        text month
        text month_of_year
        text calendar_id FK
        text holiday_key FK
        text count_in
        text created_at
        text archived_at
    }
    holiday_calendars {
        text id PK
        text name
        integer on
        text imported_at
        text covers_through
    }
    holidays {
        text calendar_id PK, FK
        text key PK
        text name
        text start_date PK
        text end_date
    }
    accounts {
    }
    plans {
    }
    transactions {
    }
    accounts ||..o{ yearly_bills : "account_id"
    transactions ||..o{ yearly_bill_events : "source_transaction_id"
    plans ||--o{ yearly_bill_shares : "plan_id"
    yearly_bills ||--o{ yearly_bill_events : "bill_id"
    yearly_bills ||--o{ yearly_bill_shares : "bill_id"
    yearly_bills ||--o{ yearly_bill_terms : "bill_id"
    holiday_calendars ||--o{ holidays : "calendar_id"
    holiday_calendars ||..o{ budget_raises : "calendar_id"
    holidays ||..o{ budget_raises : "holiday_key"
```

## Goals, wish list and what-ifs

Goals can draw on account balances. Each what-if (a row in `scenarios`) holds its own changes, salary and goal choices, and is deleted with them.

```mermaid
erDiagram
    goals {
        text id PK
        text name
        text goal_type
        integer target_amount_cents
        text target_date
        integer priority
        integer current_amount_cents
        integer planned_monthly_cents
        text notes
        text archived_at
        integer ongoing_monthly_cents
        text ongoing_started_period
        text ongoing_budget_line
        text completed_at
    }
    goal_account_links {
        text goal_id PK, FK
        text account_id PK, FK
        text mode
        integer amount_cents
        text updated_at
    }
    wishlist_items {
        text id PK
        text name
        integer cost_cents
        text kind
        text target_date
        integer priority
        text planning_category
    }
    scenarios {
        text id PK
        text plan_id FK
        text name
        integer is_default
        text income_kind
        text income_tier_id
        text income_mode
        text income_start_period
        integer income_custom_cents
        text created_at
    }
    scenario_expense_deltas {
        integer id PK
        text scenario_id FK
        text planning_category
        text period
        integer delta_cents
        text from_period
    }
    scenario_income_steps {
        integer id PK
        text scenario_id FK
        text from_period
        integer net_monthly_cents
    }
    scenario_line_overrides {
        text scenario_id PK, FK
        text planning_category PK
        integer amount_cents
        integer cut
        text note
        integer base_amount_cents
        text updated_at
    }
    what_if_changes {
        text scenario_id PK, FK
        text id PK
        integer position
        text kind
        text label
        text planning_category
        integer amount_cents
        text from_period
        text until_period
        integer loan_price_cents
        integer loan_down_payment_cents
        real loan_annual_rate
        integer loan_years
        integer loan_property_tax_year_cents
        integer loan_insurance_year_cents
    }
    what_if_rows {
        text scenario_id PK, FK
        text kind PK
        text ref_id PK, FK
        integer position
        integer is_on
    }
    what_if_goal_picks {
        text scenario_id PK, FK
        text goal_id PK, FK
        integer position
    }
    what_if_settings {
        text scenario_id PK, FK
        integer salary_gross_annual_cents
        text salary_from_period
        text additional_kind
        integer additional_amount_cents
        text additional_from_period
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
    goals ||..o{ what_if_goal_picks : "goal_id"
    goals ||..o{ what_if_rows : "ref_id"
    scenarios ||--o{ scenario_expense_deltas : "scenario_id"
    scenarios ||--o{ scenario_income_steps : "scenario_id"
    scenarios ||--o{ scenario_line_overrides : "scenario_id"
    scenarios ||--o{ what_if_changes : "scenario_id"
    scenarios ||--o{ what_if_goal_picks : "scenario_id"
    scenarios ||--o{ what_if_rows : "scenario_id"
    scenarios ||--o| what_if_settings : "scenario_id"
    what_if_changes ||..o{ what_if_rows : "ref_id"
```

## Settings and housekeeping

Tables that stand alone: settings, the history of changes, bank-sync runs and state, and the list of applied migrations. The diagram shows `_migrations` as `migrations`, because a diagram name cannot start with an underscore.

```mermaid
erDiagram
    app_settings {
        text key PK
        text value
    }
    change_log {
        integer id PK
        text entity_type
        text entity_id
        text field
        text old_value
        text new_value
        text timestamp
        text actor
    }
    sync_runs {
        integer id PK
        text source
        text started_at
        text finished_at
        text status
        integer inserted
        integer updated
        text message
    }
    simplefin_state {
        integer id PK
        text access_url
        text last_synced_at
        text earliest_backfilled
        text last_errors
    }
    migrations {
        text name PK
        text applied_at
    }
```

Every table in the data dictionary appears in exactly one area above. When a migration adds or changes a table, update the data dictionary first, then this page.
