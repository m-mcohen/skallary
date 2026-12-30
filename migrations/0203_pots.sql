-- Pots beyond the charity pot. The charity pot keeps its own stored form and is not moved here.
-- `kind` has no fixed list, so a later kind of pot needs no schema change; the app checks it.
CREATE TABLE IF NOT EXISTS pots (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  "on" INTEGER NOT NULL CHECK ("on" IN (0,1)),
  start_month TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

-- Every account that is or was the pot's. Moving the pot to another account never removes a row,
-- so the earlier account's history keeps counting. `current` marks the one in use now.
CREATE TABLE IF NOT EXISTS pot_accounts (
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  current INTEGER NOT NULL CHECK (current IN (0,1)),
  added_at TEXT NOT NULL,
  PRIMARY KEY (pot_id, account_id)
);

CREATE TABLE IF NOT EXISTS pot_year_limits (
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  limit_cents INTEGER NOT NULL CHECK (limit_cents >= 0),
  confirmed INTEGER NOT NULL CHECK (confirmed IN (0,1)),
  PRIMARY KEY (pot_id, year)
);

CREATE TABLE IF NOT EXISTS pot_marks (
  pot_id TEXT NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
  source_transaction_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (pot_id, source_transaction_id)
);
