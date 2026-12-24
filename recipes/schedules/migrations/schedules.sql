-- Schedules people create at run time. due_ms is the next time each fires (ms since 1970); null when it never will
-- again, with the reason in error. data is the JSON text its fires carry.
CREATE TABLE schedules (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  cron TEXT NOT NULL,
  timezone TEXT NOT NULL,
  missed TEXT NOT NULL CHECK (missed IN ('all', 'latest')),
  data TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  due_ms BIGINT,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX schedules_owner ON schedules (owner_id, created_at);
CREATE INDEX schedules_due ON schedules (due_ms) WHERE active = 1 AND due_ms IS NOT NULL;

-- What fired: one row per schedule and time.
CREATE TABLE schedule_fires (
  schedule_id TEXT NOT NULL,
  at_ms BIGINT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (schedule_id, at_ms)
);
