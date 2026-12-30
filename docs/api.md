# Local API and skl contract

## Who this is for

This is for developers writing scripts against their own running Skallary app, or maintaining a fork. Amounts in API requests and answers are integer cents. Command arguments labeled dollars use dollars instead. Dates use YYYY-MM-DD and months use YYYY-MM. An ID comes from a list response; URL-encode IDs and line names before placing them in a path.

## Version and the rule

API version 1 is reported as apiVersion by GET /api/instance.

The version goes up by one when a stable route or command is removed, renamed, loses a field or an argument, or changes a field's type or a status code. Adding a route, a command, a field or an optional argument does not change it.

The published route list lives in [server/api/contract.ts](../server/api/contract.ts), and command spellings in [cli/contract.ts](../cli/contract.ts). Tests compare both against the app. The checked-in [response shapes](../tests/server/api-contract.shapes.json) name the fields, including nested fields and a representative list item, without storing household values. The shapes record whether each value is text, a number, or true or false. They also say which fields may be null and which fields accept more than one kind of value. The names in category and bank maps depend on the household. Extra fields are allowed. Empty lists and null answers are possible; scripts must handle them. The tests require populated examples for promised list items unless that list is explicitly allowed to be empty. The notCovered, matchedTxnIds, candidateTxnIds and clearMonths lists may be empty; their entries must be text. A newly created what-if always has empty changes and rows; no item fields are promised by that create answer. Their populated shapes are checked on the saved what-if read routes. A 204 answer has no JSON body.

## How to reach the app

Start Skallary, then use http://127.0.0.1:4321. The server listens locally. Set FINANCE_PORT before starting to choose a different port. Use the same port with skl --port outside the sample commands window. Sample commands select their own app and reject --port and --db.

Send JSON bodies with Content-Type: application/json. These requests operate on the open app's data. A successful write appears in its screens. Check the HTTP status before parsing a response; a refused request is not a successful result. Most refusals return an error string in JSON, sometimes with ok: false. Internal or unexpected failures can return HTML. Mortgage rates can return 502 when the outside rate service cannot answer; bank sync can return 400 when no bank is linked.

## Stable routes

Only the routes below are promised. GET answers are JSON with status 200 unless refused or failed. Unless shown, there are no query arguments and no body. Path parameters select the named record. Full nested field names are in the response shapes linked above; optional fields and variants are defined in the linked domain types below.

| Method and path | What it takes | What it answers |
| --- | --- | --- |
| `GET /api/account-balance-readings` | No arguments. | Recorded balance history. List of records with accountId, recordedOn, balanceCents, asOf. |
| `GET /api/account-balances` | No arguments. | Latest account balances. List of records with accountId, balanceCents, asOf. |
| `GET /api/spending` | Optional query: `year` (four digits, defaults to this year), `line`, `plan` (budget year name or id). | 200: year, today, budgetYear (may be null), months, lastFullMonth, partMonth, lines and totals; detail with monthly figures when line is selected. Difference is budget minus spent. Refuses ambiguous budget years and unknown names. |
| `GET /api/forecast` | Optional query: `whatIf` (saved name). | 200: budgetYear, asOfDate, whatIf (may be null), horizonMonths, drawableCents, months, runway, noIncomeRunwayMonths, avgMonthlyNetCents, income, budgetEmpty, emptyBudgetPot and emptyBudgetWhatIf. budgetEmpty is true when the budget has no costs. Runway then counts only what the charity pot puts aside and, when a what-if is named, the what-if's own costs, so it can still give a month Drawable crosses zero; with nothing going out there is no runway to work out. emptyBudgetPot is null, or with an empty budget the charity pot's name, cents a month and fromPeriod, the first forecast month it takes money, counted as the Forecast counts it, with the what-if in whatIf when one is named. emptyBudgetWhatIf is null, or with an empty budget and a what-if named that adds costs, the what-if's name, cents (its costs in that month) and fromPeriod, the first forecast month they take money. Reads the Forecast screen's 24 months. Requires a budget year and balances. |
| `GET /api/what-if-check` | Required query: `name` (saved what-if name). | 200: budgetYear, asOfDate, whatIf, pricedMonth, taxSetUpNeeded, verdict, salaryNeeded, ladder, rows, budgetBeforeCents, runway and horizonMonths. Verdict and salaryNeeded are null until tax is set up. Unknown names return 404. Changes nothing. |
| `GET /api/merchant-spending` | Optional query: one of `month` (YYYY-MM), `year` (four digits) or `from` with `to` (YYYY-MM-DD), defaulting to this year; `line` (budget line); `merchant`. | 200: from, to, today, line (may be null), merchants (merchant, spentCents, charges, share), refundsCents (may be null), purchasesCents, totalCents; detail with monthly figures when a merchant is named (merchant, months, purchasesCents, refundsCents, spentCents, charges). Spent and purchases are positive and refundsCents is negative, so detail.spentCents is purchasesCents plus refundsCents. 400 for a bad argument, 404 for a name that matches nothing, or matches several merchants. |
| `GET /api/transaction-list` | Optional query: the same period (`month`, `year`, or `from` with `to`), `line` and `merchant` arguments, defaulting to this month; `limit` (1 to 10000, default 100). | 200: from, to, today, line and merchant (may be null), rows (date, merchant, amountCents, line, account) newest first and cut at limit, count and totalCents over every matching row, limit, leftOut. Spending only. amountCents is positive for money spent and negative for money that came back. leftOut is 0 when a budget line is named. 400 and 404 as above, including a merchant name that matches several merchants. |
| `GET /api/review` | No arguments. | 200: batch (the word that names this numbered list) and rows (number, sourceTransactionId, date, merchant, amountCents, account, likelyCategory), newest first. likelyCategory is null unless every earlier filed row from the same merchant has one category; it is a suggestion and files nothing. The app keeps each list for 30 minutes, at most 100 lists, and forgets them when it restarts. A row number is a short reference into that one list, not a transaction id. |
| `GET /api/accounts` | No arguments. | Accounts with the household inclusion and pot settings applied. List of records with id, name, type, institution, currency, isOwned, includeInSpend, owner, typeSource, balanceCents, availableBalanceCents, balanceDate, archived, savingsDestination, maaserPot. |
| `GET /api/accounts/manage` | No arguments. | Accounts with their stored inclusion and ownership flags. List of records with id, name, type, institution, currency, isOwned, includeInSpend, owner, typeSource, balanceCents, availableBalanceCents, balanceDate, archived, savingsDestination, maaserPot. |
| `GET /api/categorizations` | No arguments. | Recent filing log. List of records with id, createdAt, sourceTransactionId, label, fromCategory, toCategory, ruleId, adjustmentId, recurringPayeeKey, recurringAccountId, priorRecurringChoice, writtenRecurringChoice, undoneAt. |
| `GET /api/category-mappings` | No arguments. | Map of bank category name to budget category name. Keys depend on the household's mappings. |
| `GET /api/category-settings` | No arguments. | Recurring and pinned settings per category. List of records with planningCategory, recurring, recurringSource, pinned. |
| `GET /api/goal-links` | No arguments. | Goal-to-account funding links. List of records with goalId, accountId, mode, amountCents. |
| `GET /api/goals` | No arguments. | Saved goals. List of records with id, name, goalType, targetAmountCents, targetDate, priority, currentAmountCents, plannedMonthlyCents, notes, archivedAt, ongoingMonthlyCents, ongoingStartedPeriod, ongoingBudgetLine, completedAt. |
| `GET /api/holiday-calendars` | No arguments. | Imported and built-in holiday calendars. List of records with id, name, source, on, importedAt, coversThrough. |
| `GET /api/holidays` | Required query: `from` and `to` (YYYY-MM), with from no later than to. | Holiday dates in the requested range. List of records with calendarId, key, name, start, end. |
| `GET /api/instance` | No arguments. | Instance identity. Object with apiVersion, sample, walkthrough. |
| `GET /api/maaser-marks` | No arguments. | Per-transaction giving marks. List of records with sourceTransactionId, kind, countedCents, updatedAt. |
| `GET /api/merchant-renames` | No arguments. | Saved merchant renames. List of records with sourceName, displayName, createdAt. |
| `GET /api/merchant-suggestion-dismissals` | No arguments. | Dismissed merchant suggestions. List of records with id, kind, fromName, intoName, createdAt. |
| `GET /api/mortgage-rates` | No arguments. | Weekly 30-year and 15-year rates. Object with thirtyYear, fifteenYear. |
| `GET /api/plans` | No arguments. | Budget years. List of records with id, name, startDate, endDate, createdAt. |
| `GET /api/plans/:id` | Path: id. | One budget year, or null when absent. Object with id, name, startDate, endDate, createdAt. |
| `GET /api/plans/:planId/budget-extras` | Path: planId. | Budget changes, big months, month notes and matched yearly transaction IDs. Object with changes, bigMonths, notes, yearlyTxnIds. |
| `GET /api/plans/:planId/budget-lines` | Path: planId. | Expanded budget lines, including dated changes. List of records with planId, planningCategory, period, amountCents, source. |
| `GET /api/plans/:planId/budget-notes` | Path: planId. | Saved budget notes. List of records with id, planId, kind, text, status, monthlyCents, createdAt. |
| `GET /api/plans/:planId/data-quality-flags` | Path: planId. | Saved data-quality flags. List of records with id, planId, label, detail, status, resolution, createdAt. |
| `GET /api/plans/:planId/lines/:line/suggestion` | Path: planId, line. | Suggested amount and its history basis. Object with planningCategory, amountCents, basis. |
| `GET /api/plans/:planId/scenarios` | Path: planId. | Composed scenarios for a budget year. List of records with id, planId, name, isDefault, income, expenseDeltas, lineOverrides, createdAt. |
| `GET /api/plans/:planId/setup` | Path: planId. | Budget setup suggestions. Object with suggestions. |
| `GET /api/plans/:planId/snapshots` | Path: planId. | Saved figure snapshots. List of records with id, planId, asOf, drawableCents, burn3moCents, burn12moCents, note, createdAt. |
| `GET /api/plans/:planId/what-ifs` | Path: planId. | Saved what-ifs for a budget year. List of records with scenarioId, salaryGrossAnnualCents, salaryFromPeriod, changes, rows. |
| `GET /api/recurring-choices` | No arguments. | Saved recurring choices. List of records with payeeKey, accountId, choice, cadence, amountCents, label, createdAt. |
| `GET /api/rules` | No arguments. | Categorization rules. List of records with id, priority, memoContains, payeeContains, descriptionContains, mcc, accountId, amountCents, amountMinCents, amountMaxCents, action, toCategory, note. |
| `GET /api/scenarios/:id` | Path: id. | Composed scenario, or null when absent. Object with id, planId, name, isDefault, income, expenseDeltas, lineOverrides, createdAt. |
| `GET /api/scenarios/:id/what-if` | Path: id. | Saved what-if settings. Object with scenarioId, salaryGrossAnnualCents, salaryFromPeriod, changes, rows. |
| `GET /api/settings/backups` | No arguments. | Backup count, latest time and optional copy status. Object with count, lastMadeAt and copyStatus; copyStatus promises its day. Folder paths and backup error messages can contain computer paths and are not part of the contract. |
| `GET /api/settings/bank-grace` | No arguments. | Map of bank name to allowed lag in days. Keys depend on the saved banks. |
| `GET /api/settings/charity-pot` | No arguments. | Saved giving pot settings, or null. Object with on, name, kind, fixedCents, fixedFrom, counts, rateBps. |
| `GET /api/settings/guide` | No arguments. | Whether guide lines are shown. Object with show. |
| `GET /api/settings/household` | No arguments. | Household names, or null. Object with youName, partnerName. |
| `GET /api/settings/include-partner` | No arguments. | Whether partner accounts count. Object with includePartner. |
| `GET /api/settings/launch-browser` | No arguments. | Browser and profile choice, or null. Object with browser, profile. |
| `GET /api/settings/lifestyle-groups` | No arguments. | Saved category groups, or null for the standard grouping. List of records with id, name, categories. |
| `GET /api/settings/maaser-floor` | No arguments. | Floor kept in the pot account. Object with floorCents. |
| `GET /api/settings/salary` | No arguments. | Salary assumptions, benefits, tax settings and current and additional pay. Object with premiumMonthlyCents, premiumFromSettings, afterTaxBenefitsMonthlyCents, benefits, firmTaxes, paySchedule, paycheck, yearlyBillsAnnualCents, maaserRate, pot, tax, children, currentSalary, additionalSalary. |
| `GET /api/settings/seed` | No arguments. | Last budget suggestion run and when another is due. Object with lastSeedAt, windowMonths, reseedDueAt, reseedDue. |
| `GET /api/settings/setup-progress` | No arguments. | Object with any saved household, pay, tax, charity, holidays, banks, accounts or filing step (done or skipped), plus optional finishedAt. |
| `GET /api/settings/starter-filing` | No arguments. | Starter filing choice, or null inside filing. Object with filing. |
| `GET /api/settings/tax` | No arguments. | Filing status and child count; either can be null. Object with filingStatus, children. |
| `GET /api/settings/theme` | No arguments. | Theme preference. Object with theme. |
| `GET /api/settings/zelle-names` | No arguments. | Whether Zelle memo names are used. Object with on. |
| `GET /api/trailing` | Optional query: `months`, a positive whole number (default 12). | Expense total and monthly average over complete prior months. Object with months, window, totalCents, monthlyAverageCents. |
| `GET /api/transaction-adjustments` | No arguments. | Saved transaction adjustments. List of records with matchKind, sourceTransactionId, matchCategory, matchAmountCents, action, toCategory, note. |
| `GET /api/transaction-notes` | No arguments. | Saved transaction notes. List of records with sourceTransactionId, note, updatedAt. |
| `GET /api/transactions` | No arguments. | Transactions with categorization rules and transfer matching applied. List of records with sourceTransactionId, accountId, date, amountCents, sourceCategory, merchant, isTransfer, sourceUpdatedAt, description, memo, payee, mcc, pending. |
| `GET /api/transactions/uncategorized` | No arguments. | Unfiled spending transactions after preparation. List of records with sourceTransactionId, accountId, date, amountCents, sourceCategory, merchant, isTransfer, sourceUpdatedAt, description, memo, payee, mcc, pending. |
| `GET /api/wishlist` | No arguments. | Wish-list items in priority order. List of records with id, name, costCents, kind, targetDate, priority, planningCategory. |
| `GET /api/yearly/bills` | No arguments. | Active yearly bills. List of records with id, planningCategory, label, payeeKey, accountId, amountCents, months, createdAt, archivedAt. |
| `GET /api/yearly/bills/:id/charges` | Path: id. | Matching past payments for a yearly bill. List of records with id, date, amountCents, label. |
| `GET /api/yearly/heads-up` | No arguments. | Current yearly-cost reminders. List of records with kind, month, billId, cents, label. |
| `GET /api/yearly/occurrences` | Required query: `from` and `to` (YYYY-MM), with from no later than to. | Projected yearly bills and raises in the requested range. Object with bigMonths, yearlyTxnIds, occurrences, notices. |
| `GET /api/yearly/proposals` | No arguments. | Suggested bills and raises from history. Object with bills, raises. |
| `GET /api/yearly/raises` | No arguments. | Saved yearly raises. List of records with id, planningCategory, label, amountCents, createdAt, archivedAt, when. |
| `GET /api/expected-charges` | No arguments. | Monthly charges the household expects but has not paid yet, active ones only. List of records with id, label, amountCents, planningCategory, accountId, dayOfMonth, startMonth, createdAt, archivedAt. |
| `GET /api/bank/status` | No arguments. | Bank link state, sync state, accounts needing a type and feed identity. Object with connected, lastSyncedAt, earliestBackfilled, lastErrors, accountsNeedingType, accessLost, syncing, feed. setupTokenPath is specific to the computer and not part of the contract. |
| `GET /api/settings/page-layout` | No arguments. | Hidden pages and page order. Object with hidden (page ids) and order (for each sidebar group, its page ids in order; a group not named keeps the standard order). |
| `GET /api/settings/household-features` | No arguments. | Which in-screen extras are on. Object with partner, charityPot, holidays, yearlyBills, taxEstimate, each true or false. Goals and What if are switched by hiding their pages. |
| `GET /api/settings/dashboard-layout` | No arguments. | Dashboard cards hidden and their order. Object with hidden (card ids), shownAnyway (cards shown although their page is hidden), sections (section ids in order) and cards (for each section id, its card ids in order). |
| `GET /api/settings/first-steps` | No arguments. | The first steps card, as at GET /api/first-steps. |
| `GET /api/first-steps` | No arguments. | The first steps card. Object with show (the card is drawn), enabled, dismissed, steps (each with id, label, href, done) and doneCount. Each step ticks itself from the app's data. |
| `GET /api/packs` | No arguments. | Built-in starter packs, then the household's own. List of records with id, name, description, builtIn, categoryCount, ruleCount and problem (null, or why the file cannot be used). |
| `GET /api/packs/:id` | Path: id. Optional query: `forSetup` (1 gives the setup screen's own selection; that answer is internal). | One starter pack, as in its file: format, id, name, description, categories, groups and rules. See packs.md. Unknown ids return 400. |
| `GET /api/packs/:id/preview` | Path: id. Query: `choice` (standard-rules, categories-only or checklist); optional `ruleIds` (comma-separated rule ids to add). | What applying the pack would do. Object with categoriesAdded, rulesAdded, categories (the names of the categories it would add), rules (each store rule it would add, with name and category), unfiled (each name a rule would leave unfiled so a store's rule does not file it, with name and store), groups (saved, kept or standard) and note (may be null). Changes nothing. |
| `GET /api/charity-line` | No arguments. | What stopping the Charity budget line would do. Object with line (the line's name) and stop. stop is null when the line plans no money of its own from this month on; otherwise it has cents (the line's own amount a month, goal additions apart, in the first month from this month on it plans money of its own), centsFrom (that month), fromMonth (the first month it would plan nothing of its own), years (each open budget year it changes, with planId, fromMonth, wholeYear and clearMonths: a year is changed when, from this month on, its own amount is above 0 in any month or it has any one-month amount), after (what would still count on Charity: goals, null or what goals add a month with cents and fromMonth, and bigMonths, how many big months on Charity from this month on) and token (changes whenever anything the stop would change changes, in any year). Refused when no budget year from this one on has a Charity line. Changes nothing. |
| `POST /api/categorizations` | JSON: sourceTransactionId, label, fromCategory, toCategory, rule and adjustment (each may be null); optional note and recurring. See FilingInput below. | 200: { id } for the new filing log entry. |
| `POST /api/review/file` | JSON: batch (from GET /api/review), numbers (row numbers from that list), category (a category name the app knows, or Transfer); optional dryRun, true or false. makeRule is refused with 400: the route files only the rows chosen. | 200: dryRun, category, rows (each chosen row as listed, with filingId, the filing log id that Undo takes, or null in a dry run). Each row is its own filing with its own Undo; no rule is made. Every chosen row lands in the category (or as the transfer) asked for, or nothing is filed: a row that would land anywhere else is refused with 400 naming the row and where it would land. A dry run checks everything and writes nothing. 400 for numbers or a category that cannot be right; 409 when the list is not kept, or a chosen row has changed, gone or been filed since the list was made. |
| `POST /api/settings/maaser-floor` | JSON: floorCents, a nonnegative whole number. | 204, no body. |
| `POST /api/bank/sync` | No body. Requires a linked bank. Refused on sample data. | 200: { ok, summary }, with inserted, updated, accounts, holdings, errors, needsReconnect, signInNeeded, skipped and retiredPending in summary. |
| `POST /api/wishlist` | JSON: id, name, costCents, kind, priority, targetDate and planningCategory. The command sends kind wish and null date/category. | 204, no body. |
| `POST /api/accounts/:id/maaser-pot` | Account id in path; JSON: on (boolean). The command sends true. Refused for the HSA's account. | 204, no body. |
| `POST /api/plans/:planId/lines/:line/change` | Budget year and URL-encoded line name in path; JSON: amountCents, fromMonth (YYYY-MM, or null for every month). Finished months and years are locked; Paychecks reads Salary settings. | 200: { replaced }, the prior budget changes replaced by this save. |
| `POST /api/plans/:planId/what-ifs` | Budget year in path; JSON: id and name. | 201: a new WhatIf with scenarioId, salaryGrossAnnualCents, salaryFromPeriod, changes and rows. |
| `PUT /api/scenarios/:id/what-if` | Scenario id in path; JSON: scenarioId, salaryGrossAnnualCents, salaryFromPeriod, changes and rows; optional additionalSalary. See WhatIf below. | 204, no body. |
| `PUT /api/recurring-choices` | JSON: payeeKey, accountId, choice (recurring or not_recurring), cadence and label; optional amountCents. Cadence: monthly, weekly, biweekly, quarterly or annual; null when not recurring. | 204, no body. |
| `DELETE /api/recurring-choices` | Query: `payeeKey`, `accountId`; optional `amountCents` to remove only that amount match. | 204, no body. |
| `PUT /api/settings/page-layout` | JSON: hidden and order, as GET answers. Dashboard, Settings and Help cannot be hidden; a page cannot move to another group. Refused values save nothing. | 200: the saved layout. |
| `PUT /api/settings/household-features` | JSON: partner, charityPot, holidays, yearlyBills and taxEstimate, each true or false. Turning an extra off hides it; its data and the figures are kept. | 200: the saved switches. |
| `PUT /api/settings/dashboard-layout` | JSON: hidden, shownAnyway, sections and cards, as GET answers. The month bar cannot be hidden; a card cannot move to another section. | 200: the saved layout. |
| `PUT /api/settings/first-steps` | JSON: enabled, dismissed or both, each true or false. Turning the card on also clears dismissed. | 200: the first steps card as it now reads. |
| `PUT /api/pots/hsa` | JSON: on, name, startMonth (YYYY-MM) and categories (budget line names; not the giving line); optional accountId (an account id, or null for none). Everything is checked before anything is saved; with accountId, the settings and the account in use are saved together or not at all. Refused: an unknown account, the charity pot's account, a savings destination or an archived account. | 200: the HSA's settings, as GET /api/pots/hsa answers. |
| `PUT /api/pots/hsa/account` | JSON: accountId (an account id, or null). The account that was in use stays as an earlier account and keeps counting. Refused as for PUT /api/pots/hsa. | 200: the HSA's settings, as GET /api/pots/hsa answers. |
| `PUT /api/pots/hsa/limits/:year` | Year in path; JSON: limitCents, a nonnegative whole number. Saved as confirmed. | 200: the HSA's settings, as GET /api/pots/hsa answers. |
| `PUT /api/pots/hsa/marks/:id` | Transaction id in path; JSON: kind, not_hsa. Leaves a deposit or a medical payment out of the HSA's ledger; it still counts wherever else it counted. Refused for a row the HSA has no part in. | 204, no body. |
| `DELETE /api/pots/hsa/marks/:id` | Transaction id in path. | 204, no body. |
| `DELETE /api/pots/hsa/accounts/:id` | Account id in path. Removes an earlier HSA account for good; its deposits and paybacks stop counting. Refused for the account in use now. | 200: the HSA's settings, as GET /api/pots/hsa answers. |
| `POST /api/packs/:id/apply` | Pack id in path; JSON: choice (standard-rules, categories-only or checklist); optional ruleIds. Adds only missing categories and rules. Groups are saved only when the household has none saved. | 200: categoriesAdded, rulesAdded, categories, rules, unfiled, groups and note, as the preview answers. |
| `GET /api/pots/hsa` | No arguments. | The HSA's settings. Object with pot (null until first saved; else on, name, startMonth and categories, the budget lines that count as medical spending), accountId (the account in use now, or null), accountProblem (null, or why that account does not read as the HSA's right now), earlierAccountIds (earlier HSA accounts that still count) and limits (each with year, limitCents and confirmed). |
| `GET /api/pots/hsa/ledger` | Optional query: `today` (YYYY-MM-DD, defaults to the app's date). | null while the HSA is off or not saved. Otherwise year, depositsCents (put in from January 1 to today), limitCents, limitConfirmed and limitCarriedFrom (a limit carried from an earlier year is not confirmed), roomCents and overCents (null with no limit), since (the start month's first day), medicalCents, paidBackCents, paidStraightCents, notYetPaidBackCents (medical spending less paybacks; below 0 when paid back ahead), account (id and name of the account in use, or null), balanceCents and balanceDate (null with no account or no balance from the bank). Changes nothing. |
| `GET /api/pots/hsa/marks` | No arguments. | Rows left out of the HSA's ledger. List of records with sourceTransactionId, kind (not_hsa) and updatedAt. |
| `POST /api/charity-line/stop` | JSON: cents and token, the stop's cents and token from GET /api/charity-line. cents is a whole number above 0, no larger than a number holds exactly. In every budget year still open, the Charity line then plans nothing of its own from this month on: a year that starts this month or later gets a usual amount of 0, the year holding this month a change to 0 from this month, and each loses its one-month amounts from then on. Finished months and years, goal additions, big months and other lines are kept. One transaction: all or nothing. Refused when no open year has a Charity line, when it already plans nothing of its own, or when cents or token no longer matches, so a change made since the read, in any year, is never stopped unseen. | 200: stopped (the stop as GET answered it) and still (goals and bigMonths, what still counts on Charity now). |

The record definitions are [Account and NormalizedTxn](../src/domain/types.ts), [Plan, BudgetLine, BudgetChange, Goal, GoalAccountLink and WishlistItem](../src/domain/plan-types.ts), [Scenario](../src/domain/scenario.ts), [WhatIf, WhatIfChange and WhatIfRow](../src/domain/what-if.ts), [FilingInput and CategorizationLogEntry](../src/domain/categorizations.ts), [RecurringChoice](../src/domain/recurring-choices.ts), [budget notes, snapshots and quality flags](../src/domain/notes-types.ts), [yearly bills and raises](../src/domain/yearly-costs.ts), [expected charges](../src/domain/expected-charges.ts), [interview and browser choices](../src/domain/setup-progress.ts), and [bank sync summaries](../server/feeds/bankFeed.ts). The corresponding handlers are in [routes.ts](../server/api/routes.ts), [settingsRoutes.ts](../server/api/settingsRoutes.ts), [yearlyCostsRoutes.ts](../server/api/yearlyCostsRoutes.ts), [expectedChargesRoutes.ts](../server/api/expectedChargesRoutes.ts), [backupRoutes.ts](../server/api/backupRoutes.ts), [bankRoutes.ts](../server/api/bankRoutes.ts), [householdChoiceRoutes.ts](../server/api/householdChoiceRoutes.ts) and [potRoutes.ts](../server/api/potRoutes.ts). The HSA's records are defined in [health-pot.ts](../src/domain/pots/health-pot.ts). Page, Dashboard, extras and first steps answers are defined in [page-layout.ts](../src/domain/page-layout.ts), [dashboard-layout.ts](../src/domain/dashboard-layout.ts), [household-features.ts](../src/domain/household-features.ts) and [first-steps.ts](../src/domain/first-steps.ts); packs in [starter-pack.ts](../src/domain/starter-pack.ts) and [packService.ts](../server/services/packService.ts).

## skl commands

Run skl help for the same command spellings. Running-app writes accept --dry-run: it says in plain words that nothing was changed and what the result would be, though it can still read the app. With --json, a reading command prints only its JSON, with or without --dry-run. File commands expect the app closed; --db chooses the file and --json gives structured results for reads. File commands do not promise --dry-run. Spending, merchants, transactions, review, forecast, runway, what-if check and the features, pages, dashboard and pack lists also accept --json. Quote names containing spaces. A successful command exits 0; a refusal prints its reason and exits 1. Prefer the running-app command when both forms exist.

| Command | What it does and answers | App or file |
| --- | --- | --- |
| `skl spending ["<line>"] [--year YYYY] [--plan "<name>"]` | Spent, budget, difference and last year for the year so far; one line shows each month. | Open app |
| `skl merchants ["<merchant>"] [<period>] [--line "<line>"]` | Spending by merchant, as Reports shows it grouped by Merchant; one merchant shows each month. The period is --month YYYY-MM, --year YYYY, or --from with --to; default: this year. | Open app |
| `skl transactions [--merchant "<merchant>"] [<period>] [--line "<line>"] [--limit N]` | The transactions that count as spending, newest first, with the count and total of every match. The period is as for skl merchants; default: this month, 100 rows. | Open app |
| `skl review` | Lists the transactions with no category, numbered newest first, with date, merchant, amount, account and a likely category where the history is clear, and the batch word that skl review file needs. Changes nothing. | Open app |
| `skl review file <numbers> "<category>" --batch <batch>` | Files rows of that list by number (3, or 1,3,4), all or none, and only those rows; a rule for a store comes from skl file --all. A row that changed since the list was printed refuses, with nothing filed. Prints what was filed; Undo is under Recent categorizations on Transactions. | Open app |
| `skl what-if check "<name>"` | Shows the What if screen's verdict, salary needed, steps and rows. Changes nothing. | Open app |
| `skl accounts` | Lists active account names, balances and whether they count, are drawable, hold the pot or receive savings. | Open app |
| `skl account list\|include\|exclude [<accountId>] (file)` | Lists stored account flags or sets whether one account counts. Writes return its id and inclusion flag. | File |
| `skl file "<merchant>" "<category>" [--all]` | Files the matching merchant's latest charge; --all writes a future rule. Prints what was filed. | Open app |
| `skl budget change "<line>" <dollars> [--from YYYY-MM]` | Changes a budget line from this month, or --from. Prints the amount and starting month. | Open app |
| `skl budget set <planId> <category> <dollars> [--period YYYY-MM] (file)` | Sets a budget line, every month unless --period is given. Returns the saved line. | File |
| `skl plan create <id> <name> <start YYYY-MM-DD> <end YYYY-MM-DD> (file)` | Creates a budget year with an explicit id, name, start and end. Returns the created plan. | File |
| `skl plan list (file)` | Lists budget years and dates. | File |
| `skl pot floor <dollars>` | Sets the giving pot floor and prints the new floor. | Open app |
| `skl pot account "<account name part>"` | Chooses the giving pot account by a unique part of its name and prints the chosen account. | Open app |
| `skl hsa show` | Prints the HSA's settings, any earlier accounts still counted, and its ledger lines in the screen's words, the balance line included. Changes nothing. | Open app |
| `skl hsa on --account "<account name part>" [--start YYYY-MM]` | Switches the HSA on with that account in one save; the start month defaults to this month. Prints which figures move, and names an earlier account that still counts. | Open app |
| `skl hsa off` | Switches the HSA off. Its limits and marks are kept. | Open app |
| `skl hsa forget --account "<account name part>"` | Removes one earlier HSA account; its deposits and paybacks stop counting. Refused for the account in use now. | Open app |
| `skl hsa limit <dollars> [--year YYYY]` | Saves the HSA's limit for this year, or --year, as confirmed. | Open app |
| `skl hsa categories "<line>" ["<line>" ...]` | Replaces the budget lines that count as medical spending. | Open app |
| `skl hsa mark <transaction id> --not\|--clear` | Leaves one deposit or medical payment out of the HSA's ledger with --not, or counts it again with --clear. | Open app |
| `skl recurring list` | Lists the charges you marked recurring or not recurring yourself. The Recurring screen also lists the ones the app finds on its own. | Open app |
| `skl recurring mark "<merchant>" <dollars\|all> <cadence> [--account "<name part>"]` | Marks a merchant and optional amount/account as recurring. Optional --label names it; prints the saved choice. | Open app |
| `skl recurring unmark\|hide "<merchant>" [<dollars>] [--account "<name part>"]` | Removes a recurring choice with unmark, or hides it as not recurring with hide. Prints the change. | Open app |
| `skl goal add <id> <name> <dollars> [YYYY-MM-DD] (file)` | Adds a goal and returns its saved fields. Optional --type, --planned, --priority, --current, --notes and --date supply the template, monthly plan, rank, outside savings, note and target date. | File |
| `skl goal list (file)` | Lists goals with funding, status and forecast dates. | File |
| `skl goal link <goalId> <accountId> entire\|fixed [<dollars>] (file)` | Links all or a fixed amount of an account to a goal. Returns that goal's funding links. | File |
| `skl goal unlink <goalId> <accountId> (file)` | Removes an account link from a goal. Returns remaining links. | File |
| `skl wishlist add "<name>" <dollars> [--priority N]` | Adds a one-time wish and prints its name, cost and priority. | Open app |
| `skl wishlist add <id> <name> <dollars> [--priority N] (file)` | Adds a one-time wish with an explicit id. Returns the saved item. | File |
| `skl wishlist list (file)` | Lists wishes and costs in priority order. | File |
| `skl what-if add "<name>" --raise\|--set\|--new "<line>" <dollars>` | Creates a what-if: raise adds to a usual monthly amount; set replaces it; new adds a new cost. Prints the created change. | Open app |
| `skl what-if add "<name>" --once "<label>" <dollars> [--month YYYY-MM]` | Creates a one-time what-if cost, next month unless --month is given. Prints the created change. | Open app |
| `skl what-if list` | Lists the current budget year's what-ifs and their changes. | Open app |
| `skl actuals rollup (file)` | Lists monthly actual totals by category and kind. | File |
| `skl forecast [--what-if "<name>"]` | Prints the Forecast screen's 24 months: money in, money out, net and Drawable, with the runway. | Open app |
| `skl runway [--what-if "<name>"]` | Prints the Forecast screen's runway and Drawable month by month. | Open app |
| `skl sync` | Syncs the linked bank and prints new/updated counts and any sign-in or reconnection needs. | Open app |
| `skl features list [--json]` | Lists each extra (Partner, Charity pot, Holidays, Yearly bills, Goals and wish list, What-ifs, Tax estimate) and whether it is on. | Open app |
| `skl features on\|off "<extra>" [--dry-run]` | Turns one extra on or off. Its data and the figures are kept. | Open app |
| `skl pages list [--json]` | Lists the pages by sidebar group and marks the hidden ones. | Open app |
| `skl pages hide\|show "<page>"` | Hides a page from the sidebar and Help, or shows it again. Dashboard, Settings and Help cannot be hidden. | Open app |
| `skl pages order record\|plan\|model "<page>" "<page>" ...` | Sets the order of pages inside one sidebar group. Name every movable page in that group once. | Open app |
| `skl pages reset` | Shows every page in the standard order. Goals and What if stay as they are, since they are also extras. | Open app |
| `skl dashboard list [--json]` | Lists the Dashboard sections and their cards, and marks cards that are hidden or hidden with their page. | Open app |
| `skl dashboard hide\|show "<card>"` | Hides or shows one Dashboard card. The month bar cannot be hidden. | Open app |
| `skl dashboard order sections "<section>" "<section>" ...` | Sets the order of the Dashboard sections. Name every section once. | Open app |
| `skl dashboard order "<section>" "<card>" "<card>" ...` | Sets the order of cards inside one section. Name every card in that section once. | Open app |
| `skl dashboard reset` | Puts every card back in the standard order. A card whose page is hidden stays hidden with it. | Open app |
| `skl first-steps` | Lists the first steps and which are done, with how many of them. | Open app |
| `skl first-steps show\|hide` | Turns the first steps card on the Dashboard on or off. | Open app |
| `skl pack list [--json]` | Lists the starter packs with their counts, or why a file cannot be used. | Open app |
| `skl pack check <file> (file)` | Checks a pack file and says in plain words what is wrong, or that it is fine. Needs no app. | File |
| `skl pack apply "<pack>" [--rules all\|none]` | Shows what a pack would add, then adds its missing categories and, unless --rules none, its missing rules. Never removes or renames anything. | Open app |

Recurring cadences are monthly, weekly, biweekly, quarterly and annual. Amount-specific recurring commands can also select --account "<name part>". The two wishlist add forms are distinguished by their arguments: the app form supplies the id; the file form takes it explicitly.

## What is internal and may change

Every route not in the stable table is internal and may change without a version increase. This includes GET /api/health (the page heartbeat, which also carries the words for reopening the app), GET /api/simplefin/status (the compatibility alias; use /api/bank/status for scripts), other bank actions, setup actions and screen-only writes such as POST /api/first-steps/begin and POST /api/first-steps/layout-opened, which the setup interview and the Settings page use to keep the first steps card up to date. The old /api/simplefin/* bank routes continue to answer as before; their compatibility tests are separate from this stable contract.

The sample bank loader is separate from bank feeds. See [bank-feeds.md](bank-feeds.md) for the feed interface.
