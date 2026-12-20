-- entries is an example of the user's data the report exports (queries/reports/rows.sql reads it): replace it, and
-- that query, with your own table.
CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT,
  amount_cents INTEGER NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE INDEX entries_by_owner ON entries (owner_id, occurred_at);

-- One row per report a user asked for. status: queued -> running -> ready (the CSV is in the bucket at object_key)
-- | failed (the build failed for good, e.g. more than 10,000 rows or a bucket that refuses the write).
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'ready', 'failed')),
  row_count INTEGER,
  object_key TEXT,
  created_at TEXT NOT NULL,
  ready_at TEXT
);
CREATE INDEX reports_by_owner ON reports (owner_id, created_at);
