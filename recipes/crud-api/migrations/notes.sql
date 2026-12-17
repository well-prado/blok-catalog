-- One row per note, owned by the user who wrote it (auth.subject). Runs on SQLite (dev) and Postgres.
CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX notes_by_owner ON notes (owner_id, updated_at);
