-- Where the last look at the mailbox stopped (Gmail's historyId).
CREATE TABLE gmail_triage_cursor (
  mailbox TEXT PRIMARY KEY,
  history_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
