"""Back up the live database before a restart that runs migrations.

Uses the SQLite backup API (the live database keeps recent changes in a WAL file, so a
plain file copy can miss them) and opens the source read-only. Prints the backup's path,
its integrity check and row counts that must match the source.

The copy goes into the "backups" folder next to the database, beside the app's own daily
backups, tagged "manual" so the app's clean-up treats it the same way (and never deletes a
copy made in the last 24 hours). See src/domain/backups.ts for the name pattern.

Usage from the checkout root:  python scripts/backup-db.py [label]
The label is optional: letters, digits, - and _, starting with a letter or digit.
"""
import datetime
import os
import re
import sqlite3
import sys


def data_folder(base):
    """The app's data folder, by the same rule as src/data/data-folder.node.ts: skallary when it
    holds the database, otherwise finance when it does, otherwise skallary."""
    for name in ("skallary", "finance"):
        if os.path.exists(os.path.join(base, name, "finance.db")):
            return os.path.join(base, name)
    return os.path.join(base, "skallary")


label = sys.argv[1] if len(sys.argv) > 1 else ""
if label.startswith("-"):
    sys.exit(f'The label cannot start with "-" (got {label!r}). Usage: python scripts/backup-db.py [label]')
if label and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,39}", label):
    sys.exit(f"The label may use letters, digits, - and _ only, up to 40 characters (got {label!r}).")

if sys.platform != "win32" or not os.environ.get("LOCALAPPDATA"):
    sys.exit("This backup tool requires Windows and LOCALAPPDATA. No files were changed.")

folder = data_folder(os.environ["LOCALAPPDATA"])
src = os.path.join(folder, "finance.db")
if not os.path.isfile(src):
    sys.exit(f"No database at {src}")
backups = os.path.join(folder, "backups")
os.makedirs(backups, exist_ok=True)
stamp = datetime.datetime.now().strftime("%Y-%m-%d-%H%M%S")
dst = os.path.join(backups, f"skallary-backup-{stamp}-manual{'-' + label if label else ''}.db")
if os.path.exists(dst):
    sys.exit(f"{dst} already exists; try again in a second.")

s = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
t = sqlite3.connect(dst)
s.backup(t)
# A one-file copy, like the app's own backups: simpler to restore.
t.execute("pragma journal_mode=delete")
print(dst)
print("integrity", t.execute("pragma integrity_check").fetchone()[0])
for table in ["accounts", "transactions", "_migrations"]:
    a = s.execute(f"select count(*) from {table}").fetchone()[0]
    b = t.execute(f"select count(*) from {table}").fetchone()[0]
    print(table, a, b, "match" if a == b else "MISMATCH")
print("last migration", t.execute("select max(name) from _migrations").fetchone()[0])
s.close()
t.close()
