# Skallary user guide

This guide explains how to use Skallary, first screen by screen and then task by task. It uses the same words as the app's own help: press **Help** in the top bar on any screen for that screen's article, or the small **i** beside a number for its definition. Where the two ever disagree, the app's help is the one kept in step with the code.

Installing, updating and linking a bank for the first time are covered in the [README](../README.md). Every figure in this guide's examples is invented.

## Contents

1. [How the app is laid out](#how-the-app-is-laid-out)
2. [Screens](#screens)
3. [Common tasks](#common-tasks)
4. [The `skl` command](#the-skl-command)
5. [For AI tools](#for-ai-tools)

## How the app is laid out

The sidebar is grouped by what each screen is about.

1. **Record** is what actually happened: Dashboard, Accounts, Transactions and Reports.
2. **Plan** is what you intend: Budget, Recurring, and Goals (with the Wish List).
3. **Model** is what would change the picture: What if and Forecast.
4. **Notes**, **Settings** and **Help** sit below the groups.

You choose which pages show and their order inside each group under **Settings, Pages and layout** (see [Choose your pages](#choose-your-pages)). Dashboard, Settings and Help are always shown.

The bar at the top of every screen is one statement that adds up: what lands in the bank, less the charity pot put away (while one is on), less the budget, equals left over. In Month that figure is the plan, labeled **planned left over**; the Dashboard's **Left over so far** is what came in less what was spent since the 1st, so it is lower before payday. **Month** and **Year** switch it between this month and the year. The top bar also holds the period picker, the **Sync** button, the **Help** button, and the menu that reads **Real numbers**, where you turn a what-if on or off.

## Screens

### Dashboard

How is this month going, how did an earlier month end, and how close am I to my goals?

- **Spending by day** draws spending from the 1st through each day, against last month and the average month. **Compare with** adds last year or the 3-month average.
- **This month so far** shows what you have spent against the same days of last month and of the average month, and what is left over.
- **Top categories** starts folded to one line. Press it to see every category, each with what it had by the same day last month. Click an amount to see the transactions behind it.
- **Budget against actual** compares the month's budget with what you spent.
- **Income this month** shows what came in and from whom.
- **Compare periods** puts two ranges side by side as a month on average: spending, income, left over and each spending line, with the difference. Pick This month, Last month, Last 3, 6 or 12 months, This year or Last year in each box. Last 3, 6 or 12 months are this month so far plus the 2, 5 or 11 whole months before it, the same dates as Reports, and an average counts only months that are over, as on Reports. A range with no month over yet (This month, or This year in January) counts this month so far, and the other range counts the same days.
- **Waiting on you** lists transactions with no category and, when the budget has not been reviewed for 90 days, **Review your budget**.
- At the bottom: **Synced** (the last bank sync), **Rules**, **Reviewed** (the last time you applied Set up budget) and **Accounts**.

**First steps** is a card under the month bar after a new household finishes the setup interview. It lists what to do first, each step a link to where it is done: link a bank or add an account (left out when setup already did it), file the transactions waiting for a category, set up your budget, add a goal or a wish-list item, and choose your pages and Dashboard cards. Each step ticks itself when the app's data shows it done; you never tick one by hand. A step whose page is hidden is left out. **Hide this** puts the card away, and it goes away by itself when every step is done. **Settings, Guide**, **Show the first steps card** brings it back. A household that set up before this version does not see it unless it switches it on there.

**Customize** opens the Dashboard's edit view: a switch to show or hide each card, and a handle or up and down buttons to move sections and the cards inside them. **Done** saves, **Cancel** leaves things as they were, and **Put everything back** returns the standard order. See [Customize the Dashboard](#customize-the-dashboard).

**Previous month** and **Next month** beside the month name step through earlier months, as far back as the first month with transactions. **This month** comes back to today. On an earlier month, figures marked **As of today** are today's figures.

### Accounts

Everything you have, on one page. On top is net worth with a line of how it has moved. Below, every account sits in folding groups: cash, taxable investments and cards make up **Drawable**, and retirement is **Held back**. The **Summary** card adds the groups up to Drawable and All holdings. Click a group's name to fold it. To change which accounts count, use **Settings, Accounts**.

Balances are from the latest sync, not live. Archived accounts are left out. A partner's own accounts count only while the switch to include them is on.

### Transactions

What happened, row by row, and how each row was categorized.

- **All** lists every transaction in the period chosen in the top bar. The line above the table totals the rows on screen.
- **Needs a category** is the same list, showing only rows that no rule, transfer match or correction has filed.

Click a row's category to file it (see [File a charge](#file-a-charge)). Click the note icon beside the merchant to write a note. The repeat button marks a merchant recurring on that account. **Recent categorizations** lists the last 30 days of filings, each with **Undo**.

This list includes accounts that are not counted, so its totals can differ from the budget's.

Commands: `skl transactions` lists only the transactions that count as spending, newest first, for this month unless you add `--month`, `--year`, or `--from` with `--to`. Add `--merchant "<merchant>"` or `--line "<line>"` to narrow it and `--limit N` to see more than 100 rows. Its last lines give the count and total of every match, and say how many other rows this screen shows that are not spending; with `--line` it does not count the rows it left out.

### Reports

How much you spent or earned over the period, where it went, what was saved and left over, and how it compares with an earlier period. Four tabs: **Spending**, **Income**, **Cash flow** and **Left over**.

1. Pick the period in the top bar, and what to compare it with.
2. Read the total, the chart, then every category ranked by its total, with its share and monthly average. On Spending, click a category's name to see the merchants inside it for the same dates, each with its part of the category. **All transactions** opens the category's transactions; **Back to every line** returns to the list as it was.
3. Press **Merchant** beside **Group by** to rank by who was paid. A merchant's name opens its own page, with its spending by month and its transactions.
4. On Spending, type in the **Show** box to look at only some budget lines. **All categories** brings everything back.
5. Click a month or week in the chart to narrow the whole page to it. **Back to the whole period** undoes that.
6. Click any figure to see the transactions behind it.

Refunds on a spending category are on their own line, **Refunds and credits**. Transfers and accounts that are not counted are left out.

Commands: `skl merchants` prints this screen's Spending tab grouped by Merchant, for this year unless you add `--month`, `--year`, or `--from` with `--to`; `skl merchants "<merchant>"` shows one merchant month by month and gives its total after refunds, while the list gives each merchant's purchases before refunds, with refunds on their own row. Add `--line "<line>"` to look at one budget line. A period given to these commands includes any transaction dated after today, so a "so far" figure can differ from this screen's Year to date when a charge is dated ahead.

### Budget

The budget is kept one year at a time. Each year is a budget plan with a line per planning category (such as Groceries or Rent).

- **Month** shows one month line by line: the budget, what you spent with a bar, what is left, and a comparison with the 12-month or 3-month average, last month, the same month last year, or a month you pick. Mid-month, comparisons count the same days in each month. Click a line to open its panel: 12 months of spending, its note for the month, **Change budget**, **Go back to suggested** and **Add a big month**.
- **Year** shows what each line spent in the finished months, with unusual months shaded, and the budget for the months ahead. Click a finished month for that line's history and note. Click a month ahead to change the budget from that month on.
- **Charts** shows income against spending month by month, and **Running total, left over** across the plan. The running total starts at zero in the plan's first month.

**Set up budget** shows every line's suggested amount beside its current one, ticked where it would change, with the effect on Monthly budget, Left over and Salary needed before anything is applied.

Months before this month are locked: their budget changes only through **Every month of the year** in Change budget, or when Set up budget or Go back to suggested sets a line's usual amount.

### Recurring

- **Monthly** (Recurring: Monthly) lists the weekly, every-two-weeks and monthly charges that repeat, how often, what this month or next still has to come (**Remaining due**), and what was already paid. **Not recurring** hides a charge; **Show again** brings it back. Two cards at the bottom flag recurring charges the budget does not plan for, and fixed costs that no recurring charge matches (that second check looks at monthly and yearly charges together).
- **Yearly** (Recurring: Yearly) holds the quarterly and yearly recurring charges under **Recurring charges**, and the bills that come once or a few times a year, the occasional extras you plan for a month or a holiday, **Suggestions from your history**, and **Holiday calendars**. With Yearly bills switched off, the page keeps the recurring charges and hides the yearly bill cards. Each charge is on one page only, so splitting them changes no total.

Only money going out counts as a recurring charge. A charge the app found by itself drops off once it has gone a whole extra cycle past its next date, so a canceled subscription leaves by itself. A charge you marked as recurring stays until you change the mark.

### Goals and Wish List

- **Goals** shows how much is saved toward each goal, whether you are on pace (**Needed per month**, **Projected finish**), and how much balance no goal has claimed yet (**Available for goals**). A goal can be funded by linked accounts, either their **entire balance** or a **fixed amount**, plus anything saved outside them. A goal can also carry an ongoing cost, such as a mortgage, which joins the budget when you press **Start this cost** or **Mark complete**. Each card's **On What if** line says what the goal saves a month on What if. With a partner named and Partner on, each card also says who added the goal and who last changed it. A goal from before History started says only what has happened to it since.
- **Add goal** templates: **Emergency fund** suggests six months of your every-month spending budget; **Down payment** asks the **Home price** and suggests 20% of it, and **Work out the payment** starts from that price; **Retirement** offers only retirement accounts to link. Every suggestion can be changed, and a target you typed is never replaced.
- **Wish List** is a list of one-time things you want to buy, each with its cost, in the order you would buy them, with the total at the bottom. Nothing on it reaches the Budget, the Forecast or the top bar.

Goals are for tracking. Saving for a goal never changes the budget or the Forecast.

### What if

What salary do I need for the costs and goals I switch on, and does my salary cover them? Each what-if keeps one list, in your order: its own changes, each goal's saving, and each goal's ongoing cost. Every row has a switch. With a partner named and Partner on, a line under the what-if's name says who added it and who last changed it. A what-if from before History started says only what has happened to it since.

- The **verdict** at the top answers first. The **Salary ladder** under it walks from a normal month's costs to the salary needed, step by step. **Monthly** and **Yearly** flip every line of it.
- **Check a salary** tries a salary against the rows switched on.
- Add rows with **Add a cost**, **Change a cost**, **Cut a cost**, **Car**, **Mortgage** or **One-time cost**. The up and down arrows set the order.

A what-if never changes the real budget. Editing one never turns it on: only the **Real numbers** menu in the top bar does that, and the app always opens on Real numbers. While one is on, a banner says so on every screen, and Monthly budget, Salary needed and the Forecast follow it.

### Forecast

Starting from the money you can draw on today, your income from **Settings, Salary** and the budget's costs month by month, where is your cash heading over the next 24 months?

- **Runway** is how many months pass until the balance reaches zero. **Cash-flow positive** means it never does and ends no lower than it began. While the budget has no costs at all, the screen says **No budget yet** instead and links to Set up budget.
- A second figure says how long the money lasts with no income at all.
- The chart has one point per month, starting next month, and keeps going below zero so you can see how deep a shortfall gets.

The projection reads balances, income and the budget, not transactions. Saving for a goal is never in the forecast.

Commands: `skl forecast` prints this screen's 24 months (money in, money out, net and Drawable) with the runway; `skl runway` prints the runway and Drawable month by month. Add `--what-if "<name>"` to count a what-if, as picking it in the top bar does. With an empty budget both say so and point to Set up budget on the Budget screen, as the screen does. If a charity pot still puts money aside then, or the what-if counted adds costs of its own, they say how much, and the month Drawable reaches zero if that alone runs it down; the "If no money came in" line is left out.

### Notes

The decisions and spending cuts you locked in, what Drawable and spending read at past points (snapshots, newest first), and any open problems with the data. Nothing on this screen can be edited.

### Settings

- **Bank connection**: whether the bank feed is connected and current, which banks need a sign-in, each account's type, and the **Categorization rules** list with a search box, delete, and **Rebuild learned rules**.
- **Accounts**: each account's **Owner**, and the switches **Counted** (its transactions count toward spending), **Drawable** (its balance counts toward cash you can use), **Money put away**, and **Archive**.
- **Mappings**: which budget line each incoming bank category rolls up into. A mapping cannot be deleted; map the category back to its own name to undo it.
- **Starter packs**: add a starter pack's categories and store rules after setup. It names what it would add before anything changes, and asks before adding. See [Use a starter pack](#use-a-starter-pack).
- **Merchants**: renames, **Suggested merges**, and names on Zelle payments.
- **Salary**: current salary, additional salary, pay stub figures, benefits, tax (filing status and children), and, under **Set-aside pot**, the **Charity** and **Health savings account (HSA)** cards.
- **Guide**: the switch for the "This page answers" line, and **Show the first steps card**.
- **Pages and layout**: **Features**, a switch for each extra (see [Turn extras on or off](#turn-extras-on-or-off)), then every page with a switch to show it and a handle or up and down buttons to move it inside its group. **Put everything back** shows every page in the standard order and leaves the feature switches as they are.
- **Appearance**: Light, Dark or Match my computer.
- **Backups**: when the last backup was made, **Open the folder**, and **Also copy backups to**. See [Back up and restore](#back-up-and-restore).
- **History**: who changed what, and when, with a filter by person and by subject. It records changes, not looking. It does not record light or dark appearance, the guide switch, first steps and setup progress, or opening folders and windows. When one person repeats a change to the same thing within 10 minutes, the repeats may show as one line. It starts when this version is first run, shows whose sign-in was used (not who held the phone), and shows an AI tool using `skl` as the person whose computer it runs on. On a home server, `skl` run on the server itself shows as On the server, and its bank syncs show as Automatic. Commands marked (file) are not recorded. It is kept for good and is in the backups.
- **Household**: the account owner's name and the partner's, and **Still to set up** for any interview step you skipped.
- **About**: the version, the license and the link to the source code.

### The setup interview

The first time you start the app, it asks a short set of questions. Only the first step (what you want to use) and your name are required. A skipped step never fills in a guess: each screen that needs it shows a **Set this up** card. You can come back to any step under **Settings, Household**, **Still to set up**.

1. **What do you want to use?** A switch for each extra: Partner, Set-aside pot, Holidays, Yearly bills, Goals and wish list, What-ifs and Tax estimate. Accounts, Transactions, Budget, Dashboard, Forecast and Settings are always on. An extra you switch off leaves the menu, the Dashboard, the interview and `skl help`, and its steps below are skipped. You can change these later under **Settings, Pages and layout**.
2. **Who is in your household.** Your name, and a partner's if there is one (with Partner off, just yours).
3. **How you are paid.** Yearly base salary or monthly pay into the bank, and how often you are paid. With Tax estimate off, only monthly pay into the bank. Enter the pay you get now: it starts as **Already being paid**. A later start month is allowed, but the Forecast counts no pay before it; starting a new job, keep your current pay here and add the new job as a what-if.
4. **Your tax estimate.** Filing status and number of children.
5. **Set-aside pot.** Set aside money for one purpose, such as charity or a health savings account (HSA). Each kind is off until you switch it on. For charity, **Start from** offers starting points (a tenth of pay, your own percent, a set amount a month or a year) and names to pick from; they only fill in the boxes, and nothing is saved until you choose **Save**. For an HSA, see [Track a health savings account (HSA)](#track-a-health-savings-account-hsa).
6. **Holidays.** Switch on US national holidays, or import a calendar file.
7. **Link your banks.** Connect SimpleFIN Bridge (see the README), or skip to start by hand.
8. **Your accounts.** Whose each account is and what type it is.
9. **How to start filing.** First a **Starting set**: a starter pack of categories and store rules, such as Standard US household, Single renter or Family with a mortgage. Then how much of it to use: categories with well-known stores filed for you, categories only, or categories with a list of stores to tick. See [Use a starter pack](#use-a-starter-pack).
10. **Your first budget.** **Make this year's budget** creates the year and opens Set up budget.

### The sample and the walk-through

The sample is a made-up household that never connects to a bank. It keeps its own data in its own folders and runs on its own port, so it never mixes with your data.

- **Start-Sample.cmd** starts the walk-through: a blank sample on the first-run interview, with the answers filled in. On **Link your banks**, press **Use the sample bank** to load a year of made-up accounts and purchases. Each run builds a fresh one.
- **Start-Sample.cmd --filled** opens a sample that already has a year of data. It is built once and reopened as it is.

Either way, a minimized window keeps the sample running (close it to stop the sample). To run `skl` commands on the sample, double-click **Sample-Commands.cmd** in the **skallary** folder: it opens a PowerShell window titled **Skallary Sample commands**, and commands typed there reach only the sample.

## Common tasks

Each task gives the clicks, what will happen, and the `skl` command when there is one. Commands marked "(file)" in `skl help` write the database file directly and work with the app closed; the others talk to the open app, so its screens show the change.

### Link your banks

1. Sign up at SimpleFIN Bridge and link your banks there. Make a setup token and copy it.
2. Open the app's data folder. In the interview's **Link your banks** step, press **Open the folder**. Outside the interview, the data folder is `skallary` inside your Windows account's AppData, Local folder. Paste `%LOCALAPPDATA%\skallary` into the File Explorer address bar (`%LOCALAPPDATA%\finance` on a copy set up before the folder was renamed); **Settings, Bank connection** shows the token's full path.
3. Save the token in that folder as `simplefin-token.txt` with Notepad (Save as type: All files).
4. Press **Connect**, in the interview step or on **Settings, Bank connection**.

What will happen: the app reads your accounts and transactions. After that, press **Sync** in the top bar to bring in new ones. The app also syncs by itself when you open it if the last sync is more than 12 hours old. A setup token works once.

Command: `skl sync` runs a sync and says how many transactions are new or updated, and which banks need a sign-in.

To fix a bank listed in red under **Settings, Bank connection**: press **Open SimpleFIN Bridge**, sign in to that bank there, come back and press **Sync**.

### File a charge

1. Open **Transactions, Needs a category**, or **Waiting on you** on the Dashboard.
2. Click the row's category (or **File as**) and type to narrow the list.
3. Optionally type a **Note**, and tick **This repeats** with how often.
4. Pick a category, type a new name and choose **Create**, or pick **Transfer (not spending)** if the money only moved between your own accounts.

What will happen: the row is filed. A message at the bottom says what was filed; press **Undo** in it, or use **Recent categorizations** on Transactions within 30 days. Picking a category on a row with no category files every transaction from that payee the same way, past and future.

Command: `skl file "<merchant>" "<category>"` files the latest charge from that merchant. Add `--all` to file every charge from that merchant from now on (a rule). Use `"Transfer"` as the category for a transfer.

### Review charges with no category by number

Useful from a terminal, or with an AI tool such as Claude Code walking through the list with you.

1. Run `skl review`. It lists every transaction with no category, newest first, numbered from 1, with its date, merchant, amount, account and a likely category when every earlier charge from that merchant was filed the same way. It also prints a batch word for this list.
2. Run `skl review file <numbers> "<category>" --batch <batch>` with that batch word, for one row (`3`) or several (`1,3,4`). It files only the numbers you choose; to file a store's other charges too, make a rule with `skl file "<store>" "<category>" --all`. Add `--dry-run` to check first without filing.

What will happen: the rows you chose are filed, all of them or none. A likely category is only a suggestion; nothing is filed until you file it. The numbers belong to that one list and last 30 minutes. If a bank sync has changed, removed or filed one of the chosen rows since the list was printed, nothing is filed and you are asked to run `skl review` again, so a number never files a different transaction. Each filing is listed under **Recent categorizations** on Transactions, with **Undo**. If an earlier correction would put a chosen row somewhere other than the category you named, nothing is filed and the refusal names the row and where it would land.

### Make a rule

A rule files every charge from a payee the same way.

1. File a charge as above, and switch on the box under the category list so the choice also becomes a rule for that payee.
2. To check or remove rules, open **Settings, Bank connection** and search **Categorization rules**. Deleting a rule asks first and cannot be undone.

What will happen: past and future transactions from that payee follow the rule, unless a correction you made on a single row says otherwise.

Command: `skl file "<merchant>" "<category>" --all`.

### Set up a budget year

1. Open **Budget**. If there is no budget for this year, choose **Set up budget**. In the interview, the last step offers **Make this year's budget**.
2. Review the suggested amounts from your spending history. Type amounts for lines you want to budget, even where the suggestion is zero.
3. Tick the changes you want to keep and press its button. The button counts what you ticked, such as **Apply 3 changes** or **Apply 1 change**; with nothing ticked it reads **Keep as is**.

What will happen: the year's budget is saved, and Monthly budget, Left over and Salary needed move with it. From December 1, a button for next year appears on the Month tab. It names the year, such as **Start 2027 budget**, and opens Set up budget for the new year; nothing is created until you press the button there.

Commands (file): `skl plan create <id> <name> <start YYYY-MM-DD> <end YYYY-MM-DD>` makes an empty budget year, and `skl plan list` lists them. The screen is the better way, because it fills in suggestions.

### Change a budget line

1. On **Budget, Month**, click the line to open its panel.
2. Press **Change budget**. It offers the line's history to fill in.
3. Choose **from a month on** (something changed) or **every month of the year** (it was wrong all year). It shows Left over before and after.
4. Save.

What will happen: the line's amount changes for the months you chose. **Go back to suggested** clears your changes and returns the line to the app's own amount. **Add a big month** plans a one-off cost in one month without raising the usual amount.

Command: `skl budget change "<line>" <dollars>` sets the line for every month of the current budget year. Add `--from YYYY-MM` to change it from that month on. For example, `skl budget change "Groceries" 650 --from 2026-11`. The file form `skl budget set <planId> <category> <dollars> [--period YYYY-MM]` writes one amount directly.

To see how the budget is doing, use `skl spending`. It lists each spending line's spent, budget, difference (budget minus spent; below zero is over budget) and the same months last year, for the year so far, as the Budget screen's Year tab counts them. `skl spending "<line>"` shows one line month by month. Add `--year YYYY` for another year, and `--plan "<name>"` to pick the budget year when two start in the same year.

### Track yearly bills

1. Open **Recurring**, then the **Yearly** tab.
2. Press **Add a yearly bill**. Give its name, who it is paid to, the budget line, the months it is due, and the amount (leave it blank if you do not know it yet).
3. Or look at **Suggestions from your history** and press **Add** on a bill the app found.
4. **Take it out of the line** lowers the line's usual amount by the bill's share, so the bill is not counted twice.

What will happen: the budget plans for the bill in its months, and the app marks it paid when it matches a payment by the payee's name. **Tick as paid** and **Pick the payment** fix a match by hand. When a bill cost a different amount, **Accept the new amount** plans next year with it.

For a month that costs more, such as gifts around a holiday, press **Add an occasional extra**: pick the line and amount, then once, every year in a month, or around a holiday. Holidays come from the calendars switched on under **Holiday calendars**: the built-in US national holidays, or a calendar file (.ics) saved from Google Calendar, Outlook or Apple Calendar and imported under **Import a calendar file**.

For charges that repeat monthly, weekly and so on, use **Recurring, Charges** instead. Commands: `skl recurring list` lists your marks; `skl recurring mark "<merchant>" <dollars|all> <cadence>` marks a charge recurring (cadence: monthly, weekly, biweekly, quarterly or annual); `skl recurring unmark "<merchant>"` removes a mark; `skl recurring hide "<merchant>"` marks it not recurring. Add `--account "<name part>"` when the merchant charges more than one account.

### Track a health savings account (HSA)

The HSA is one kind of set-aside pot, beside charity. It needs the Set-aside pot extra on.

1. Open **Settings, Salary**. Under **Set-aside pot**, on the **Health savings account (HSA)** card, switch on **I have an HSA**.
2. Choose **The HSA's account**, type your limit for this year, pick the month medical spending counts from, and tick what counts as medical spending (Medical and Dental to start). Press **Save HSA**. The app asks first and names every figure that can move: deposits into the account are read as money set aside, not as income, saving or spending.
3. On **Budget**, open a line you ticked. Its panel shows the HSA's ledger: what is in the HSA, what went in this year against your limit, and medical spending against what the HSA paid back to you.
4. On **Transactions**, a deposit or a medical payment carries the switch **Counts toward HSA**. Switch it off to leave that row out of the HSA's ledger; it still counts everywhere else.

Command: `skl hsa show` prints the same ledger; `skl hsa on --account "<name>"` switches it on. See [The `skl` command](#the-skl-command).

### Plan a what-if

1. Open **What if**. Pick a what-if, or press **New what-if** and name it.
2. Add rows: **Add a cost** (a new monthly cost), **Change a cost** or **Cut a cost** (an existing line), **Car** or **Mortgage** (price, down payment, rate, years), or **One-time cost** (an amount in one month).
3. Switch rows on and off and read the verdict and the ladder.
4. To see the whole app with it, pick it in the **Real numbers** menu in the top bar (on a phone, the branch icon). Press **Turn off** in the banner to go back.

What will happen: the what-if is saved as you go but never changes the real budget.

Commands: `skl what-if add "<name>" --raise "<line>" <dollars>` adds to a line's usual monthly amount; `--set "<line>" <dollars>` replaces it (zero cuts it); `--new "<line>" <dollars>` adds a new cost; `--once "<label>" <dollars> [--month YYYY-MM]` adds a one-time cost. `skl what-if list` lists them. `skl what-if check "<name>"` shows what this screen shows for one what-if: the verdict, the salary needed, each step and the rows with their switches. It changes nothing. A what-if needs a budget year.

### Add to the wish list

1. Open **Goals, Wish List** and press **Add item**.
2. Give the name and the cost.
3. Drag a row by its handle to change the order. The top wish is served first.

What will happen: the item is listed with the total at the bottom. Delete asks first and cannot be undone.

Command: `skl wishlist add "<name>" <dollars> [--priority N]`. The file forms are `skl wishlist add <id> <name> <dollars>` and `skl wishlist list`.

Goals have file commands too: `skl goal add <id> <name> <dollars> [YYYY-MM-DD]`, `skl goal list`, `skl goal link <goalId> <accountId> entire|fixed [<dollars>]` and `skl goal unlink <goalId> <accountId>`.

### Back up and restore

The app backs itself up: the first time you use it each day, it saves a copy of the database in the `backups` folder inside its data folder. It keeps the newest backup from each of the 10 most recent days you used it, plus one from each of the last 12 months.

1. Open **Settings, Backups** to see when the last backup was made, and press **Open the folder** to see them.
2. To keep a second copy, type a folder's full path under **Also copy backups to**, such as a USB drive, and press **Save**. Copies are not encrypted.

To restore:

1. Close the app.
2. In the data folder, move `finance.db` somewhere safe, with `finance.db-wal` and `finance.db-shm` if they are there.
3. Copy the backup you want into the data folder and rename it `finance.db`.
4. Start the app.

There is no `skl` command for backups.

### Choose your pages

1. Open **Settings, Pages and layout**.
2. Switch a page off to hide it from the sidebar and from Help. Its data stays, and a link to it from another screen still opens it.
3. Drag a page by its handle, or use its up and down buttons, to move it inside its group. A page cannot move to another group.
4. **Put everything back** shows every page in the standard order. The feature switches stay as they are.

From a terminal: `skl pages list`, `skl pages hide "<page>"`, `skl pages show "<page>"`, `skl pages order plan "Budget" "Goals" "Recurring"` (name every page in the group once) and `skl pages reset`.

### Customize the Dashboard

1. On the Dashboard, press **Customize**.
2. Switch a card off to hide it. The month bar cannot be hidden. A card whose page is hidden (such as Goals) is hidden with it, and the edit view says why.
3. Move whole sections up and down, or the cards inside a section. A card stays in its own section.
4. Press **Done** to save, or **Cancel** to leave things as they were. **Put everything back** returns the standard order.

The same layout is used for this month and for earlier months. From a terminal: `skl dashboard list`, `skl dashboard hide "<card>"`, `skl dashboard show "<card>"`, `skl dashboard order sections ...`, `skl dashboard order "<section>" ...` and `skl dashboard reset`.

### Turn extras on or off

The extras are Partner, Set-aside pot (charity and an HSA), Holidays, Yearly bills, Goals and wish list, What-ifs and Tax estimate.

1. Open **Settings, Pages and layout**, **Features**.
2. Switch an extra off to hide its screens, Dashboard cards and interview steps, and to leave its commands out of `skl help`. Switching an extra off hides it; it does not block it. Its commands still work if you type them, its saved data is kept and no figure changes. Switching it back on restores everything. Each switch has one line under it saying what the extra does.
3. While the Set-aside pot is switched off and the charity pot still sets money aside (a share of your pay or a set amount), this screen says how much a month, since your figures still count it, and offers **Also stop putting money aside**. That turns the pot itself off, keeping its settings for when you turn it back on. Your figures change only if you press it. The screen says this each time you open it, not only when you switch. Once the pot puts nothing aside, if your Charity budget line still plans money of its own from this month on, the screen says how much a month and offers a second button, **Also stop planning $X a month for Charity**, each time you open the screen. That button sets that line to $0 from this month on in this year's budget and every later one, one-month amounts included; earlier months and finished years keep their budget. If a goal adds to Charity or you planned a big month on it, those are kept, and the app says what they still add. Each button changes only its own part. If you later switch the Set-aside pot back on, the charity pot stays stopped until you start it again in Settings, Salary, and the app says so.
4. With Partner off, the partner's choices are hidden but what you saved still counts. If that leaves a partner's own accounts out, Settings, Accounts says so; if the charity pot counts other accounts than your own and shared ones (and a partner's, when you have one), Settings, Salary names the ones it counts. Turn Partner on to change either.

From a terminal: `skl features list`, then `skl features off "Holidays"` or `skl features on "Holidays"`.

### Use a starter pack

A starter pack is a set of categories, groups and store rules. Skallary comes with three: Standard US household (the usual starting set), Single renter and Family with a mortgage. You can add your own pack files to a `packs` folder inside your data folder; [packs.md](packs.md) explains the file.

- **At setup:** pick it under **How to start filing**, **Starting set**.
- **Later, in the app:** open **Settings**, **Starter packs**. Pick a pack and how much of it to use; **What it would add** names each new category and store rule before anything changes. Press **Add from this pack**, then **Add** to confirm. The result, like the confirmation, says where the new rules and categories show up.
- **Later, from a terminal:** run `skl pack list`, then `skl pack apply "<pack>" --dry-run` to see what it would add, then the same without `--dry-run`. Add `--rules none` to add only its categories.

A pack only adds categories and rules you are missing. It never removes or renames anything. Its new rules file matching purchases, as any rule you add does. New store rules are listed under Settings, Bank connection, and a new category shows in Settings, Mappings once a purchase is filed under it. Its groups become your groups only if you have not saved your own; the command says so, since your groups change how spending is grouped on What if. `skl pack check <file>` checks a pack file you are writing and says in plain words what is wrong.

### Start the sample

1. In the **skallary** folder, double-click **Start-Sample.cmd**, or run `.\Start-Sample.cmd` in PowerShell.
2. Click **Next** through the interview. On **Link your banks**, press **Use the sample bank**.
3. Finish the interview, then choose **Set up budget** and press **Apply** with the number of changes (such as **Apply 12 changes**).

Run `.\Start-Sample.cmd --filled` to skip the interview and open a sample with a year of data. Close the sample's minimized window to stop it.

## The `skl` command

`skl` does many of the things the screens do, from a terminal. Run `skl help` for the full list, grouped by screen. In PowerShell outside the sample's commands window, type `.\skl` from the **skallary** folder, or add the folder to your PATH.

- Commands without "(file)" talk to the open app, so its screens show the change. Add `--dry-run` to preview a change without making it.
- Commands with "(file)" work with the app closed. Add `--json` for structured results; `skl spending`, `skl merchants`, `skl transactions`, `skl review`, `skl forecast`, `skl runway`, `skl what-if check`, `skl features list`, `skl pages list`, `skl dashboard list` and `skl pack list` take it too.
- When a command reads the sample, its first line says "Sample data (invented), not your own." Your own data gets nothing extra.
- `--port <n>` picks which running app to reach, and `--db <path>` picks a database file. In the **Skallary Sample commands** window these are refused: commands there reach only the sample.
- When a command refuses, it says why and names the step to take, such as opening Budget and choosing Set up budget.

The commands, as `skl help` lists them:

| Screen | Command | What it does |
| --- | --- | --- |
| Accounts | `skl accounts` | Lists accounts with balances and their switches. |
| Accounts | `skl account list\|include\|exclude [<accountId>]` (file) | Lists accounts, or switches one's Counted on or off. |
| Accounts | `skl file "<merchant>" "<category>" [--all]` | Files a merchant's latest charge, or all of them with `--all`. |
| Budget | `skl budget change "<line>" <dollars> [--from YYYY-MM]` | Changes a line for the year, or from a month on. |
| Budget | `skl budget set <planId> <category> <dollars> [--period YYYY-MM]` (file) | Writes one budget amount. |
| Budget | `skl plan create <id> <name> <start> <end>` (file) | Makes a budget year. |
| Budget | `skl plan list` (file) | Lists budget years. |
| Budget | `skl pot floor <dollars>` | Sets the least the charity pot's account keeps. |
| Budget | `skl pot account "<account name part>"` | Makes an account the charity pot's account. |
| HSA | `skl hsa show` | The HSA's settings and its ledger, in the screen's words. Changes nothing. |
| HSA | `skl hsa on --account "<account name part>" [--start YYYY-MM]` | Switches the HSA on with that account, and says which figures move. |
| HSA | `skl hsa off` | Switches the HSA off; its limits and marks are kept. |
| HSA | `skl hsa forget --account "<account name part>"` | Removes an earlier HSA account picked by mistake. |
| HSA | `skl hsa limit <dollars> [--year YYYY]` | Saves this year's limit, or another year's. |
| HSA | `skl hsa categories "<line>" ["<line>" ...]` | Sets the budget lines that count as medical spending. |
| HSA | `skl hsa mark <transaction id> --not\|--clear` | Leaves one row out of the HSA's ledger, or counts it again. |
| Budget | `skl spending ["<line>"] [--year YYYY] [--plan "<name>"]` | Spent, budget, difference and last year for the year so far: every line, or one line by month. |
| Reports | `skl merchants ["<merchant>"] [<period>] [--line "<line>"]` | Spending by merchant, as Reports shows it grouped by Merchant; one merchant shows each month. |
| Transactions | `skl transactions [--merchant "<merchant>"] [<period>] [--line "<line>"] [--limit N]` | The transactions that count as spending, newest first, with the count and total of every match. |
| Review | `skl review` | Lists the transactions with no category, numbered, with a likely category where the history is clear. Changes nothing. |
| Review | `skl review file <numbers> "<category>" --batch <batch>` | Files rows of that list by number, all or none. A rule for a store comes from `skl file --all`. |
| Recurring | `skl recurring list` | Lists your recurring and not-recurring marks. |
| Recurring | `skl recurring mark "<merchant>" <dollars\|all> <cadence>` | Marks a charge recurring. |
| Recurring | `skl recurring unmark\|hide "<merchant>" [<dollars>]` | Removes a mark, or hides a charge as not recurring. |
| Goals | `skl goal add\|list\|link\|unlink ...` (file) | Adds, lists and links goals. |
| Wish list | `skl wishlist add "<name>" <dollars>` | Adds a wish. |
| What-ifs | `skl what-if add\|list ...` | Adds or lists what-ifs. |
| What-ifs | `skl what-if check "<name>"` | The What if screen's verdict, salary needed, steps and rows for one what-if. Changes nothing. |
| Forecast | `skl forecast [--what-if "<name>"]` | The Forecast screen's 24 months: money in, money out, net and Drawable, with the runway. |
| Forecast | `skl runway [--what-if "<name>"]` | The Forecast screen's runway, and Drawable month by month. |
| Forecast | `skl actuals rollup` (file) | Monthly actual totals by line. |
| Bank | `skl sync` | Runs a bank sync. |
| Settings | `skl features list [--json]` | Lists each extra and whether it is on. |
| Settings | `skl features on\|off "<extra>"` | Turns an extra on or off. Its data and the figures are kept. |
| Settings | `skl pages list [--json]` | Lists the pages by sidebar group and marks the hidden ones. |
| Settings | `skl pages hide\|show "<page>"` | Hides or shows a page. |
| Settings | `skl pages order record\|plan\|model "<page>" ...` | Sets the page order inside one group; name every page in it once. |
| Settings | `skl pages reset` | Shows every page in the standard order. |
| Dashboard | `skl dashboard list [--json]` | Lists the sections and cards and marks the hidden ones. |
| Dashboard | `skl dashboard hide\|show "<card>"` | Hides or shows a card. |
| Dashboard | `skl dashboard order sections "<section>" ...` | Sets the order of the sections; name every section once. |
| Dashboard | `skl dashboard order "<section>" "<card>" ...` | Sets the card order inside one section; name every card in it once. |
| Dashboard | `skl dashboard reset` | Puts every card back in the standard order. |
| Dashboard | `skl first-steps` | Lists the first steps and which are done. |
| Dashboard | `skl first-steps show\|hide` | Turns the first steps card on or off. |
| Settings | `skl pack list [--json]` | Lists the starter packs. |
| Settings | `skl pack check <file>` (file) | Checks a pack file you wrote. Needs no app. |
| Settings | `skl pack apply "<pack>" [--rules all\|none]` | Shows what a pack would add, then adds its missing categories and rules. |

## For AI tools

If you are an AI tool (such as Claude Code or Codex) helping someone with their budget:

1. Read [AGENTS.md](../AGENTS.md) first. It sets the rules: use `skl`, say what you will change and wait for a yes, and pass a refusal's words on.
2. Run `skl help` before anything else. It is the source of truth for command forms; this guide may lag behind it.
3. Compute figures through `skl` (for example `skl spending` or `skl spending "<line>"`), not by querying the database. `skl forecast` and `skl runway` give the Forecast screen's figures, and `skl what-if check "<name>"` gives the What if screen's verdict and salary needed. Spending totals depend on rules, corrections, transfer matching, category mappings, which accounts count, and the charity pot, and a plain query gets them wrong.
4. Read [the data dictionary](data-dictionary.md) to understand what the app stores and how its figures are derived.
5. Use this guide to tell the person which screen and clicks do what they asked, when no command does it.

## Data folders on a Mac or Linux

On a Mac, new installs keep data in `~/Library/Application Support/skallary`. On Linux, they use `$XDG_DATA_HOME/skallary` when `XDG_DATA_HOME` names a folder you set, starting with `/`, or `~/.local/share/skallary` otherwise. The database is `finance.db` inside that folder. An existing database under `~/skallary` or `~/finance` keeps being used until a database exists in the new location; nothing is moved. Sample folders sit beside the app's folder, named `skallary-walkthrough` and `skallary-sample`. On a Mac or Linux, use `start.sh` and `start-sample.sh` from a terminal (for example, `sh start-sample.sh --filled`).
