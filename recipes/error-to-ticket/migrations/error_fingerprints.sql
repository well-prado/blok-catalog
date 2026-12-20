-- One row per kind of error: its fingerprint (SHA-256 of service, type and message), how many times it happened, and
-- the Plane work item opened for it the first time.
CREATE TABLE error_fingerprints (
  fingerprint TEXT PRIMARY KEY,
  service TEXT NOT NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  count INTEGER NOT NULL,
  issue_id TEXT,
  issue_sequence INTEGER,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);
CREATE INDEX error_fingerprints_last_seen ON error_fingerprints (last_seen);
