-- The change history: one line per thing someone did, with who did it as a code, never an address. The app joins one
-- person's quick repeat changes into one line. No CHECK lists, so a later kind of thing needs no rebuild.
CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  at TEXT NOT NULL,
  who TEXT NOT NULL,
  verb TEXT NOT NULL,
  kind TEXT NOT NULL,
  thing_id TEXT NOT NULL,
  said TEXT NOT NULL,
  thing_name TEXT,
  old_value TEXT,
  new_value TEXT
);
CREATE INDEX history_thing ON history (kind, thing_id, id);
