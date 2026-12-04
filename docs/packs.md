# Starter packs

A starter pack is a starting set for sorting spending: a list of categories, the groups
that gather them on the What if screen, and rules that file purchases at well-known
stores. Setup offers a choice of packs at the filing step. You can also apply one later
with `skl pack apply`.

Three packs come with the app: Standard US household, Single renter, and Family with a
mortgage. You can write your own as a plain text file.

## Where packs live

- Built-in packs are the files in the `packs` folder of the app itself.
- Your own packs go in the `packs` folder inside the app's data folder. On Windows that is
  `%LOCALAPPDATA%\skallary\packs`. Copies set up before the app was renamed keep their data
  in `%LOCALAPPDATA%\finance`, and the `packs` folder goes there instead. Create the folder
  if it is not there.

Any file ending in `.json` in those folders is a pack. A file with a problem still shows in
`skl pack list`, with what is wrong, and cannot be applied. A file of yours whose id matches
a built-in pack's id is refused, so give it its own id. Pack entries must be regular files
inside that folder. Links, including Windows junctions, are refused.

## The file

A pack is a JSON file. Here is a small, invented one. A real pack needs every category the
app reads by name (see below), so this one is shortened to show the shape.

```json
{
  "format": 1,
  "id": "student-flat",
  "name": "Student in a shared flat",
  "description": "Shared rent, groceries and a few streaming rules.",
  "categories": [
    { "name": "Paychecks", "side": "income" },
    { "name": "Interest", "side": "income" },
    { "name": "Dividends", "side": "income" },
    { "name": "Rent", "side": "spending" },
    { "name": "Groceries", "side": "spending" },
    { "name": "Taxi & Ride Shares", "side": "spending" },
    { "name": "Charity", "side": "spending" },
    { "name": "Investing", "side": "saving" },
    { "name": "Retirement", "side": "saving" }
  ],
  "groups": [
    { "name": "Home and food", "categories": ["Rent", "Groceries"] },
    { "name": "Charity", "categories": ["Charity"] }
  ],
  "rules": [
    { "id": "aldi", "name": "Aldi", "match": "aldi", "category": "Groceries" },
    { "id": "uber", "name": "Uber", "match": "uber", "category": "Taxi & Ride Shares", "skips": "uber eats" }
  ]
}
```

- `format` is always `1`.
- `id` is lower case letters, digits and hyphens, up to 40 characters. It is what
  `skl pack apply` and the setup screen use to name the pack.
- `name` is 1 to 60 characters and `description` is 1 to 140.
- Each category has a `name` and a `side`: `income`, `spending` or `saving`.
- Each group has a `name` (up to 40 characters) and the category names it holds. A group may
  hold only categories the pack lists.
- Each rule has a store `name`, a `match` (the words to look for on a statement, in any
  capitals), and the `category` its purchases are filed under, which the pack must list.
  `id` names the rule for the checklist. `skips` is optional: a longer name that contains the
  match and that this rule must leave alone, so a rule for "uber" can leave "uber eats" to
  its own rule.

## The six names every pack must keep

The app's figures read some categories by name, so a pack cannot drop or move them:

- Paychecks, Interest and Dividends must be income.
- Charity must be spending.
- Investing and Retirement must be saving.

These names, and Other Income, are saved with their standard spelling even when the file
uses different capitals. References in groups and rules use that same spelling.

Other sides follow from the same reading. A category may be marked income only if it is
Paychecks, Interest, Dividends or Other Income, because no other name is counted as income.
A category may be marked saving only if it is Investing or Retirement. A spending category
must not have a name the figures would count as income, such as one that contains the word
"income" or is "Bonus".

## Limits

- Up to 200 categories, 30 groups and 500 rules.
- A match is at least 2 characters, or it would file almost everything.
- Two rules cannot match the same text after trimming spaces and ignoring capitals.
- A JSON object cannot repeat a key, even with an escaped spelling. Keep just one value.
- Category names may differ in more than capitals: "Groceries" and "groceries" count as the
  same name, and a pack cannot list both.
- A file larger than 256 KB is refused. A byte order mark at the start of the file, which
  some Windows editors add, is fine.

## What applying a pack does

Applying a pack only adds. It adds the categories the household does not already have, and
the rules for stores it does not already have a rule for. It never removes, renames or moves
anything, and applying the same pack again adds nothing.
An existing rule that leaves a store unfiled is kept too. Review it in Settings, Mappings
if you want to change that choice. Applying a pack is one operation: if saving fails,
none of its changes are kept. Existing budget amounts stay as they are.

Store names do not reveal everything in a purchase. The built-in packs file Walmart under
Shopping, since it sells more than food. The Subway restaurant rule requires "subway
restaurant" so transit tickets stay unfiled. Trader Joe's accepts spellings with or without
the apostrophe. You can review and adjust rules for your own statement text.

Groups follow one rule. If you have not saved your own groups, a pack whose groups differ from
the standard ones saves them as yours. That changes how spending is grouped on What if, so the
preview says so. If you already have your own groups, they are kept and the pack's are not
applied.

## Commands

- `skl pack list` shows every pack, with its id and how many categories and rules it holds.
- `skl pack check <file>` checks a file on disk and says what is wrong, or that it is fine.
  It does not need the app running.
- `skl pack apply "<pack>" [--rules all|none]` applies a pack by its id or its name.
  An exact id takes precedence over a name. If two packs share a name, use the id from
  `skl pack list`. `--rules all` (the default) adds the pack's rules too; `--rules none`
  adds categories without rules, and can still save the pack's groups as described above.
  It first says how many categories and rules it would add, and names any effect on
  your groups. Add `--dry-run` to stop after that preview.

## Offering a pack to the project

Send a pull request that adds one file to the `packs` folder. Use national brands only, no
local shops or people, and invented values only. Run `skl pack check` on it first.
