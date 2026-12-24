-- Where each scheduled read stopped: one row per thing a workflow looks at again and again.
CREATE TABLE poll_cursors (
  source TEXT PRIMARY KEY,
  cursor TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
