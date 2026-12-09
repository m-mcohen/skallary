# Contributing to Skallary

Skallary is a Windows budgeting app. The React interface talks to a
local Node.js server, which stores data in SQLite.

## Build and run

Use 64-bit Node.js 22 or newer. From the repository root in PowerShell:

1. Run `npm ci` to install the locked dependencies.
2. Run `npm run build` to type-check and build the interface.
3. Run `.\scripts\start-sample.cmd` to open the app with invented data. To stop
   it, close the sample's minimized console window.

On a Mac or on Linux, use `./start-sample.sh` in place of `.\scripts\start-sample.cmd`,
and `./bin/skl` in place of `skl`.

Use the sample for manual checks. Keep sample data and test fixtures invented.
Keep personal information and credentials out of code, fixtures, logs, and
pull requests.

## Check changes

Run these commands from the repository root. The Node option keeps Node 26's
built-in storage from interfering with tests that simulate a browser.

```powershell
$env:NODE_OPTIONS = "--no-experimental-webstorage"
npm run typecheck
npm test
```

Test the changed behavior at the simplest level that proves it. For a new test,
temporarily undo the corresponding fix, check that the test fails for the
expected reason, and restore the fix.

## Code and database conventions

- Keep calculation and validation in the shared domain code when possible.
- Write interface labels and help in plain language that explains what users
  can do and what will happen.
- Add schema changes in a new, uniquely numbered migration in `migrations/`.
  Keep migrations additive and schema-only. Use application code for data changes.
  Keep existing migrations and their numbers intact.
- Test that a new migration applies to a fresh database and that applying the
  migrations again makes no further changes.

## Using the app's commands

When someone asks you to change or look at their budget, use the `skl` command
rather than editing the database or the code.

- Run `skl help` first. It lists every command, grouped by screen.
- `docs/user-guide.md` explains each screen and task with its command.
  `docs/data-dictionary.md` explains every table, column and setting, and
  which figures are easy to get wrong. Use it to understand the data, not to
  compute figures yourself.
- For questions about spending against budget, such as "How did we do on
  groceries this year?", run `skl spending` or `skl spending "<line>"`. Add
  `--year YYYY` for another year.
- For questions about a merchant, such as "How much did we spend at the grocery
  store in March?", run `skl merchants "<merchant>"`. It gives that merchant's
  total after refunds. `skl merchants` alone ranks every merchant by purchases,
  before refunds. Add `--month YYYY-MM`, `--year YYYY`, or `--from` with `--to`.
- For questions about single purchases, such as "What did we buy last weekend?"
  or "Were we charged twice?", run `skl transactions` with the same period
  options, and `--merchant "<merchant>"` or `--line "<line>"` to narrow. It
  lists only what counts as spending. Take totals from its last lines; do not
  add up rows yourself, because the list can be cut short.
- For uncategorized transactions, such as "What still needs a category?", run
  `skl review`. It numbers the rows and prints a batch word. To file, say
  which rows and category you will file and wait for a yes, then run
  `skl review file <numbers> "<category>" --batch <batch>`, adding `--rule`
  only if they want every charge from that one merchant filed, past and
  future, in every account. Run `--dry-run` first and pass on what else the
  rule would file. A likely category is a suggestion; never file one
  without a yes. If filing refuses
  because the list changed, run `skl review` again; never reuse old numbers.
- For "Could we afford X?", add X as a what-if (after a yes), then run
  `skl what-if check "<name>"`. It prints the What if screen's verdict and the
  salary needed, and changes nothing.
- For "How long would our money last?", run `skl runway` or `skl forecast`.
  They print the Forecast screen's figures. Add `--what-if "<name>"` to count
  a what-if.
- When a command's first line says it read the sample, say that the figures
  are invented sample data.
- Answer from what `skl` prints. Do not download the app's data into files,
  query its local address directly, or read the database or the code to
  work out figures. If no command answers the question, say so and name the
  closest command.
- In Git Bash, run `./skl` from the repository folder; `skl.cmd` is not found
  there by its bare name.
- Prefer the commands that talk to the running app (those without "(file)" in
  `skl help`). The app's screens then show the change.
- Before changing anything, say in plain words what you will change and wait
  for a yes. `--dry-run` previews a change without making it.
- In the **Skallary Sample commands** window, never pass `--db` or `--port`.
  Commands there reach only the sample, and those options are refused.
- If a command refuses, pass its words on. It names the step to take, such as
  opening Budget and choosing Set up budget.
