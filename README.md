# Skallary

A budget and planning app that runs on your own computer: Windows, Mac or Linux. Your numbers stay on your computer.

## What it is

Skallary reads your bank accounts, files each purchase under a category, and compares each month with the budget you set. It shows what you spent, what is left, where your pay went, and where the year is heading. It also plans for the bills that come once a year and for the months that cost extra, like a holiday.

It is for someone who likes working with numbers, is not a developer, and is willing to follow a careful guide once. You do not write or change any code to use it.

![The dashboard, with sample data](docs/images/dashboard.png)

## What it does not do

Please read this before you install.

1. It is built and used on Windows. Mac and Linux are tested automatically on every change, and not yet by a person. If something is wrong there, please open an issue.
2. It is for the United States only. The tax estimate and the built-in holidays are American.
3. It assumes you are paid a salary. Self-employed income and irregular pay are not planned for.
4. It is a personal project, shared as is. No support is promised, and nothing here is financial, tax, or legal advice.
5. Bug reports are welcome. Open an issue on this page and say what you did, what you expected, and what happened. Please leave out real account numbers and balances.

## Install

Skallary runs on 64-bit Windows and needs **Node.js 22 or newer (tested with 26)**, 64-bit (x64). If you already have Node.js 22, update to the latest 22 release before running setup. The steps below are for Windows; on a Mac or Linux, see [On a Mac or Linux](#on-a-mac-or-linux) after them.

### 1. Install Node.js and Git

Node.js runs the app. Git downloads it and lets you get updates. Install each tool once. You can use either option for each one.

To open a terminal, open the Windows Start menu, type **Terminal**, and press Enter. In Windows Terminal, use a **PowerShell** tab. You can also search for **Windows PowerShell** and open it directly.

**Node.js**

- In Windows Terminal or PowerShell, run:
  ```powershell
  winget install --id OpenJS.NodeJS.LTS --exact --architecture x64
  ```
- Or download the **Windows Installer (.msi)** for **x64** from [nodejs.org](https://nodejs.org/en/download). Use the standard choices and leave the optional tools for native modules unchecked.

**Git**

- In Windows Terminal or PowerShell, run:
  ```powershell
  winget install --id Git.Git --exact
  ```
- Or download the Windows installer from [git-scm.com](https://git-scm.com/download/win) and use the standard choices.

Close the terminal and open a new PowerShell window. Run these one at a time to check that both are installed:

```powershell
node -v
git --version
```

### 2. Download and set up Skallary

In PowerShell, run each line in order. The first line goes to your Windows user folder, where Git will create a folder named **skallary**.

```powershell
cd $env:USERPROFILE
git clone https://github.com/m-mcohen/skallary
cd skallary
npm run setup
```

Setup downloads the app's packages and builds its screens. It may take a few minutes. It needs no Python or build tools. If PowerShell says running scripts is disabled, use `npm.cmd run setup`.

### 3. Start Skallary

In File Explorer, open the **skallary** folder and double-click **Start.cmd**. Or run `.\Start.cmd` from PowerShell in that folder. The app opens in your browser. Keep the Command Prompt window open while you use the app. Close it to stop the app. The app also stops on its own about 10 minutes after you close its last browser window.

### On a Mac or Linux

1. Install **Node.js 22 or newer** from [nodejs.org](https://nodejs.org/en/download), and **Git** from [git-scm.com](https://git-scm.com/downloads). On Linux, also install `lsof` if your system does not have it (the sample uses it to check its port); on Debian or Ubuntu, `sudo apt install lsof`.
2. Open a terminal and run these one at a time:
   ```sh
   git clone https://github.com/m-mcohen/skallary
   cd skallary
   npm run setup
   ```
3. Start the app with `./start.sh` from the **skallary** folder. It opens in your browser. Keep the terminal open while you use the app; press Ctrl+C in it to stop the app.

Everywhere this README says **Start.cmd**, use `./start.sh`; for **Start-Sample.cmd**, use `./start-sample.sh`; and for `skl`, use `./bin/skl` (for example, `./bin/skl help`).

## Try it with sample data first

You can look around before you set anything up. The sample is a made-up household. Nothing in it is real, and it never connects to a bank.

1. Follow the install steps above through `npm run setup`.
2. In the **skallary** folder, double-click **Start-Sample.cmd**. In PowerShell, run `.\Start-Sample.cmd`.
3. A black window shows its progress while it builds a blank sample. This takes a few seconds.
4. Your browser opens on the first-run interview, with the made-up household's answers already filled in. Click **Next** through each step.
5. On **Link your banks**, click **Use the sample bank**. It loads a year of made-up accounts and purchases, ending today. In your own copy, this is where SimpleFIN connects instead.
6. Finish the interview, then choose **Set up budget** and **Apply changes** to see the budget, the dashboard, and the charts with a year of data.

Each time you run **Start-Sample.cmd**, it stops the sample it started before and builds a fresh, blank one. To start over, run it again.

To skip the interview and open a sample that already has a year of data, run `.\Start-Sample.cmd --filled` in PowerShell. That sample is built once and reopened as it is on later starts.

On a Mac or Linux, run `./start-sample.sh` for the walk-through or `./start-sample.sh --filled` for the filled sample, from the **skallary** folder. No extra windows open there. Instead, the terminal prints the line to type to run `skl` commands on the sample; it takes the place of the **Skallary Sample commands** window described below. The sample stops on its own about 10 minutes after you close its last browser tab.

Either way, a minimized window opens, and you can open one more when you want it:

- A minimized Command Prompt window keeps the sample running. To stop the sample, open it from the taskbar and close it. The sample also stops on its own about 10 minutes after you close its last browser tab.
- A PowerShell window titled **Skallary Sample commands**, opened by double-clicking **Sample-Commands.cmd** in the **skallary** folder while the sample is running. The `skl` commands you type there reach only the sample, never your own data. It lists the commands once when it opens. See **Using Skallary with AI tools** below.

The sample keeps its own data in separate folders under your Windows account's AppData, Local folder, so it never mixes with your own. Paste either path into the File Explorer address bar: `%LOCALAPPDATA%\skallary-walkthrough` for the walk-through and `%LOCALAPPDATA%\skallary-sample` for the filled sample. Starting either one stops a walk-through that is running. A walk-through does not start while the filled sample is running; close the filled sample's window first.

## The first-run interview

The first time you start the app, it asks a short set of questions. Only the first step and your name are required. You can skip every other step and come back later: a screen that needs an answer you skipped shows a small "set this up" card that takes you to the step. Everything can be changed later in Settings.

![The first step of the interview](docs/images/interview-first-step.png)

1. **What do you want to use?** Switch off any extra you do not need: Partner, Set-aside pot, Holidays, Yearly bills, Goals and wish list, What-ifs, and Tax estimate. An extra you switch off disappears from the menu, the Dashboard, the interview and `skl help`, and the steps below that belong to it are skipped. Nothing is lost: switch it back on in **Settings, Pages and layout**. Accounts, Transactions, Budget, Dashboard, Forecast and Settings are always on.
2. **Who is in your household.** Type your name. Add a partner's name, or leave it blank if it is just you. With no partner, the partner is hidden everywhere.
3. **How you are paid.** Choose your yearly base salary or the amount that lands in your bank each month. Then say how often you are paid: weekly, every two weeks, twice a month, or monthly. If you have a pay stub, you can enter its figures to replace the estimates for those items.
4. **Your tax estimate.** Covered in its own section below.
5. **Charity.** Covered in its own section below.
6. **Holidays.** Covered in its own section below.
7. **Link your banks.** Covered in its own section below.
8. **Your accounts.** Say whose each account is (yours, your partner's, or shared) and what type it is, such as checking, savings, or credit card.
9. **How to start filing.** First pick a **starting set**, a starter pack of categories and store rules: Standard US household, Single renter, or Family with a mortgage (see "Make it yours" below). Then choose how purchases get their categories. The first choice gives you standard categories and files purchases at well-known stores for you. The second gives you the categories only, and you file each purchase yourself. The third gives you the categories and lets you tick the stores you use from a list. If you skip this step, you get the second choice.
10. **Your first budget.** The app creates this year's budget and opens **Set up budget**. Review the suggested amounts from your spending history. Type in any missing amounts or replace suggestions with your own. Check the boxes for the changes you want to save, then click **Apply changes**. The button shows how many changes you selected.

You can start without bank history. Skip **Link your banks** if you want to start by hand. On **Set up budget**, enter what you expect to spend on each line you want to budget for, even if the suggested amount is zero. Click **Apply changes** to save your amounts.

## Linking your banks through SimpleFIN Bridge

SimpleFIN Bridge is a separate service that reads your bank accounts for you and hands the numbers to apps like this one. It costs about $15 a year, paid to SimpleFIN. This app has no other way to read your banks.

1. Sign up at SimpleFIN Bridge (https://beta-bridge.simplefin.org) and link your banks there.
2. Make a **setup token** there and copy it. A setup token is a long line of letters and numbers that lets one app read your linked accounts.
3. In the app's **Link your banks** step, press **Open the folder**. This opens the app's data folder, where it keeps your budget and bank records. To open it yourself, paste `%LOCALAPPDATA%\skallary` into the File Explorer address bar and press Enter. Windows fills in the path to your account's app data folder. If your copy was set up before the folder was renamed, use `%LOCALAPPDATA%\finance` instead (see "Where your data lives"). On a Mac or Linux, the folder is listed in "Where your data lives".
4. Open Notepad and paste the token. Choose **File**, then **Save As**, and go to the app's data folder. Set **Save as type** to **All files** and save as `simplefin-token.txt`. This prevents Notepad from adding a second `.txt`.
5. Back in the app, press **Connect**.

The token unlocks every linked bank, so it stays on your computer as a file. It is never typed into a page of the app. Do not email it, post it, or put it in a shared folder.

After the first link, you can press **Sync** at the top of any screen to bring in new transactions.

## Yearly bills and raises

Some costs come once or a few times a year: car insurance, a water bill every three months, a membership. Others make one month cost more, like gifts in the holiday season. Open **Recurring**, then the **Yearly** tab.

![The Yearly tab](docs/images/yearly-costs.png)

- **Add a yearly bill.** Name it, pick the budget line it belongs to, and say the amount and the months it is due. The app plans for it in those months and marks it paid when it sees the payment in your bank.
- **Add a raise.** A raise is extra money a budget line needs. Pick the line and the amount, then choose when: once in a month, every year in a month, or around a holiday. A raise tied to a holiday repeats every year and moves with the holiday's month by itself. A holiday that spans two months counts in the month it starts, unless you change that.
- **Suggestions from your history.** The app looks at your past spending and proposes bills and raises. You accept or ignore each one.

## Set-aside pot

A set-aside pot is money you set aside for one purpose. There are two kinds, charity and a health savings account (HSA), each on its own card in **Settings, Salary** and in the interview's Set-aside pot step. Each is off until you switch it on.

### Charity

If you set money aside for charity, the app can plan for it. You name it yourself.

1. Switch it on and type the name you want to see, for example "Charity", or pick one of the suggested names.
2. Choose how much: a share of the pay that lands in your bank (a percent), a set amount each month, or a set amount each year. **Start from** offers starting points (a tenth of pay, your own percent, a set amount a month, or a set amount a year) that fill in these choices for you; nothing is saved until you press Save.
3. Press Save.

It then appears as its own line in the budget and in the top bar. You can change it later in Settings, then Salary.

### Health savings account (HSA)

Switch on **I have an HSA**, choose the HSA's account, type your yearly limit, and tick what counts as medical spending. Deposits into the account then count as money set aside, not as income, saving or spending. A medical line's panel on the Budget screen shows what went in this year against your limit, and the medical spending the HSA has not yet paid back to you. See the [user guide](docs/user-guide.md#track-a-health-savings-account-hsa).

## The tax estimate

This step is optional. If you complete it, the app estimates your federal income tax, Social Security, and Medicare, so that take-home pay and the forecast are closer to real.

1. Choose how you file: single, married filing jointly, or head of household.
2. Type the number of children, from 0 to 10.

It is an estimate, not tax advice, and it will not match your return. State tax is not estimated. In **Settings**, then **Salary**, enter pay-stub figures to replace the estimates for those items. The app still estimates items you leave blank. If you skip this step, the screens that need it show a card that takes you back.

## Holidays

Some of your costs follow holidays. The app knows holidays in two ways.

- **US national holidays** are built in. They are the 11 federal holidays, and they come from fixed rules, so they never run out. Switch them on in the Holidays step, or later under "Holiday calendars" on the **Yearly** tab of **Recurring**.
- **Any other calendar** comes from a file you choose. The app never goes online to fetch a calendar. It reads a file from your computer. The file must be an `.ics` file, which is the standard calendar file format. Each all-day entry in it becomes a named holiday on its date.

![Holiday calendars on the Yearly tab](docs/images/holidays.png)

### Worked example: the Jewish holidays

1. In your browser, go to https://www.hebcal.com, a free site for Jewish calendars. Find its holidays section and its option to download a calendar file. The site changes its layout from time to time, so look for words like "Download" and "iCalendar" or ".ics".
2. Choose the holidays you want and a range of years that covers the next few years. Download the file. It ends in `.ics`.
3. In the app, open **Recurring**, then the **Yearly** tab, and find **Holiday calendars**.
4. Under **Import a calendar file**, type a name such as "Jewish holidays". Choose the `.ics` file you downloaded, then import it.
5. The new calendar appears in the list with the dates it covers. Make sure its switch is on.
6. Now add a raise and choose one of those holidays. It follows the holiday's date every year for as long as the file covers.

The same steps work for any calendar that can be exported as an `.ics` file, such as school holidays or a holiday list from your employer. The app warns you when a calendar's dates are about to run out. When that happens, download a newer file and press **Replace from a new file** next to the calendar.

## Make it yours

Skallary shows everything at first. You can trim it to what your household uses. Nothing you hide is deleted, and no figure changes.

- **Extras.** In **Settings, Pages and layout**, under **Features**, switch off any extra you do not use (the same switches as the interview's **What do you want to use?** step). Its screens, cards, interview steps and commands go away, and its data is kept for when you switch it back on.
- **Pages.** In **Settings, Pages and layout**, hide a page from the sidebar or move it up or down inside its group. Dashboard, Settings and Help always stay. **Put everything back** returns the standard pages and order.
- **Dashboard.** Press **Customize** on the Dashboard to hide cards and change the order of sections and of the cards inside them. Press **Done** to save, or **Put everything back** for the standard layout.
- **First steps.** After the interview, a **First steps** card on the Dashboard lists what to do first, each with a link, and ticks each step off by itself. Hide it whenever you like; **Settings, Guide** brings it back.
- **Starter packs.** A starter pack is a starting set of categories, groups and store rules. Pick one in the interview, or add one later with `skl pack apply`. A pack only adds what you are missing; it never removes or renames anything. You can write your own; [the pack guide](docs/packs.md) explains the file.
- **Charity presets.** In the Charity settings, **Start from** fills in common choices, such as a tenth of pay, that you can then adjust.

The same changes can be made from a terminal with `skl features`, `skl pages`, `skl dashboard`, `skl first-steps` and `skl pack`. The [user guide](docs/user-guide.md) walks through each one.

## A tour of the main screens

- **Dashboard** shows this month so far: income, spending, and where it went.
- **Budget, Month** compares each line with its budget and with your usual month.
- **Budget, Charts** shows monthly cash flow and a flow chart of where your pay went.
- **Settings** holds the bank connection, your accounts, your salary, charity, and how the app looks.

![The monthly budget](docs/images/budget.png)

![Where your pay went](docs/images/sankey.png)

![Settings, Salary](docs/images/settings-salary.png)

## Using Skallary with AI tools

Skallary has a command named `skl` that does many of the things the screens do. Because it runs in a terminal, an AI command-line tool such as Claude Code or Codex can use it for you.

Two longer documents help people and AI tools alike: the [user guide](docs/user-guide.md) walks through each screen and common tasks, with the matching `skl` command, and the [data dictionary](docs/data-dictionary.md) explains every table, column and setting in the database and how the screens' figures are worked out. The [entity relationship diagram](docs/erd.md) shows how the tables link to each other.

### How it works

1. **The app has no AI inside it.** The AI tool runs on its own, in a terminal, and types `skl` commands the way a person would. Then it reads what the commands print.
2. **Where the commands go.** Most commands talk to the open app at its local address on this computer, so a change shows up when you switch back to the browser. Commands marked "(file)" in `skl help` read or write the database file instead, and work with the app closed.
3. **The guide each tool reads.** The **skallary** folder includes a short guide for AI tools, `AGENTS.md`. Codex reads `AGENTS.md`. Claude Code reads `CLAUDE.md`, which loads `AGENTS.md`. Start the tool in the **skallary** folder so it finds the guide.
4. **It asks first.** The guide tells the tool to say what it will change and wait for your yes. Whether the tool also asks before running each command depends on the tool's own settings.
5. **What the AI sees.** The AI sees the text the commands print, and the tool sends that text to its AI provider over the internet. Skallary itself sends nothing anywhere except the bank and rate requests described in "Where your data lives". So a question about groceries shares your grocery totals with that provider, and a question about an account shares what the command prints about it. Ask only what you are willing to share.
6. **The sample stays the sample.** In the **Skallary Sample commands** window, commands reach only the sample, never your own data.

### Getting started

1. Open PowerShell in the **skallary** folder. To try it on the sample, use the **Skallary Sample commands** window instead.
2. Run `skl help` to see every command, grouped by screen.
3. Start your AI tool in the same window and ask in plain words. For example:

| You ask | The command it runs |
| --- | --- |
| "How did we do on groceries this year?" | `skl spending "Groceries"` |
| "Where are we over budget this year?" | `skl spending` |
| "What if our rent went up $200 a month?" | `skl what-if add "Rent up" --raise "Rent" 200` |
| "Could we afford it?" (after adding the what-if) | `skl what-if check "Rent up"` |
| "How long would our money last?" | `skl runway` |
| "Add a $2,000 trip to the wish list." | `skl wishlist add "Trip" 2000` |

`skl spending` shows each spending line for this year so far: what was spent, the budget for the same months, the difference, and last year's spending for the same months. Add a line's name to see that line month by month, or `--year 2025` for another year. If two budget years start in the same year, the command names them; add `--plan "<name>"` to choose one. The figures are the same ones the Budget screen's Year view shows.

`skl what-if check "<name>"` shows what the What if screen shows for one what-if: whether your salary covers it, the salary you would need, and which rows are switched on. It changes nothing. `skl forecast` and `skl runway` show the Forecast screen's 24 months and runway; add `--what-if "<name>"` to count a what-if, as picking it in the top bar does.

When a command reads the sample, its first line says "Sample data (invented), not your own."

A what-if needs a budget year. If there is none yet, the command says where to make it: **Make this year's budget** on the interview's last step, or **Budget**, **Set up budget** once the interview is done.

In PowerShell outside the commands window, type `.\skl` instead of `skl`, or add the **skallary** folder to your PATH. In Git Bash, which some AI tools use as their terminal, type `./skl` in the **skallary** folder, or add the folder to your PATH and type `skl`. On a Mac or Linux, type `./bin/skl` in the **skallary** folder, for example `./bin/skl help`.

## For developers

- [The local API and `skl` guide](docs/api.md) lists the routes and commands that scripts can rely on, what each takes and answers, and the version rule.
- [The starter pack guide](docs/packs.md) explains how to write a pack file.
- [The bank feed guide](docs/bank-feeds.md) explains how a bank feed plugs in.
- Every pull request and every change to main runs the install, the type check and the tests on Windows, Mac and Linux. To run them yourself, see [AGENTS.md](AGENTS.md).

## Where your data lives, and how to back it up

Everything you enter and everything your banks send is saved in one folder on your computer:

On Windows, this is the `skallary` folder inside your account's AppData, Local folder. Paste `%LOCALAPPDATA%\skallary` into the File Explorer address bar to open it.

| System | Folder |
|---|---|
| Windows | `%LOCALAPPDATA%\skallary` |
| Mac | `~/Library/Application Support/skallary` |
| Linux | `~/.local/share/skallary` |

On a Mac or Linux, a database already in a `skallary` or `finance` folder directly inside your home folder keeps being used. Nothing is moved.

On Linux, a folder you set in `XDG_DATA_HOME` (a full path starting with `/`) is used in place of `~/.local/share`. The database is `finance.db` inside the data folder. Sample folders sit beside it, named `skallary-walkthrough` and `skallary-sample`.

Copies of the app set up before this folder was renamed keep using `%LOCALAPPDATA%\finance`, and nothing is moved. The folder holds your database (`finance.db`) and, if you linked banks, your `simplefin-token.txt`. The app asks SimpleFIN for your transactions. It also fetches public mortgage rates from the St. Louis Fed's FRED service. The rate request sends only the names of the rate series.

To back up:

1. Close the app (close the black window).
2. Copy the whole data folder (`skallary`, or `finance` on an older copy) to a USB drive or another safe place.
3. Treat the copy as private. It holds your finances and your bank token.

To restore, close the app and copy the folder back to the same place.

### Running it on a home server

Skallary has no sign-in. It listens only to the computer it runs on, so anyone who can reach it can see and change everything. To use it from your phone or a second computer, run it on an always-on computer behind an HTTPS proxy on that same computer that only your own devices can reach, such as Tailscale Serve. Never put it on the open internet.

Set these before starting the server there:

| Setting | What it does |
|---|---|
| `SKALLARY_ALLOWED_HOSTS` | The exact name you open it under, such as `money.example.net`. Every other name is refused. |
| `SKALLARY_ALLOWED_DEVICES` | The addresses of the only devices that may use it, such as `100.64.0.7`, separated by commas. Set this when other devices share your private network. The proxy must report the device's real address in `X-Forwarded-For`, as Tailscale Serve does. With Tailscale Serve, use its HTTPS mode: its TCP mode reports no address. A firewall on the server does not see connections that Tailscale Serve answers. |
| `SKALLARY_SIGN_IN_ME` | The address you sign in to the proxy with, such as `alex@example.net`. It names who made each change in History. It needs `SKALLARY_ALLOWED_DEVICES`. With neither sign-in setting, changes made through the proxy show as "Not recognized". With only one of the two set, the other person's changes show as "Not recognized". The proxy must write `Tailscale-User-Login` itself and drop any copy a visitor sends, as Tailscale Serve does. |
| `SKALLARY_SIGN_IN_PARTNER` | The same for your partner: the address your partner signs in with, different from yours. It needs `SKALLARY_ALLOWED_DEVICES` too. |
| `FINANCE_NO_OPEN=1` | Does not open a browser window on the server. |
| `FINANCE_NO_IDLE_STOP=1` | Keeps running when no window is open. |
| `FINANCE_NO_AUTOSYNC=1` | Does not ask your banks each time it starts. Use Sync in the app, or a timer. |

Keep one copy of your data. After moving `finance.db` to the server, rename the old one and put a file named `moved-to.txt` beside it that holds only the new address, such as `https://money.example.net`. The Start menu entry then opens that address and `skl` asks the app there. To undo the move, put the database back.

### Backups

The app also backs up your data by itself. The first time you use it each day, it saves a copy of the database in the `backups` folder inside the data folder (on Windows, open the app's data folder in File Explorer, then open `backups`): `%LOCALAPPDATA%\skallary\backups`, or `%LOCALAPPDATA%\finance\backups` on an older copy. It keeps the newest backup from each of the 10 most recent days you used the app, plus one from each of the last 12 months, and deletes older backups it made itself. It never deletes other files.

Under **Settings**, **Backups** you can see when the last backup was made and open the folder. You can also choose a second folder under **Also copy backups to**, such as a USB drive or a cloud-synced folder. The app then copies each daily backup there too and keeps the same number of copies. If that folder cannot be reached on a given day, the app skips the copy and shows a note in Settings. The copy is not encrypted, so pick a folder only you can reach.

To restore a backup:

1. Close the app (close the black window).
2. In the data folder, move `finance.db` somewhere safe, along with `finance.db-wal` and `finance.db-shm` if they are there.
3. Copy the backup you want from the `backups` folder into the data folder and rename it `finance.db`.
4. Start the app.

## Updating

Your budget and bank records live in your app data folder (see "Where your data lives"). Updating the app leaves that folder in place.

1. Close the Command Prompt window that is running Skallary. If the sample is running, close its window too.
2. In File Explorer, open the **skallary** folder. Click the address bar, type `powershell`, and press Enter.
3. Run these commands one at a time:
   ```powershell
   git pull
   npm run setup
   ```
   If PowerShell says running scripts is disabled, use `npm.cmd run setup`.
4. Double-click **Start.cmd** to open the updated app.

On a Mac or Linux, stop the app (Ctrl+C in its terminal), then run `git pull` and `npm run setup` in the **skallary** folder, and start it again with `./start.sh`.

## Known issues

The sample launcher cannot run if your Windows app data folder path contains an apostrophe. The regular app can still run.

## License

Skallary. Copyright (C) 2026 m-mcohen.

This app is free software, shared under the GNU Affero General Public License, version 3 or (at your option) any later version. The full text is in the `LICENSE` file.

In plain words:

1. You can use it, change it, and share it, for yourself or with others.
2. If you share a changed version, or run a changed version for other people over the internet (for example as a website), you must offer them its source code under the same license.
3. It comes with no warranty: it is shared as is, without support.

This summary is for convenience. The `LICENSE` file is what counts.
