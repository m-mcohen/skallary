-- Monthly charges the household expects but has not paid yet ("Add a recurring charge", "Not in my spending yet").
-- Recurring: Monthly shows one from its start month on until a payment for it comes in or the recurring finder has a
-- series for the same name. Removing one sets archived_at; rows are never deleted.
CREATE TABLE IF NOT EXISTS expected_charges (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  planning_category TEXT NOT NULL,
  account_id TEXT,
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  start_month TEXT NOT NULL,
  created_at TEXT NOT NULL,
  archived_at TEXT
);
