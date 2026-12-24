CREATE TABLE receipts (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  merchant TEXT NOT NULL,
  tax_id TEXT,
  issued_on TEXT,
  category TEXT NOT NULL,
  total_cents BIGINT NOT NULL, -- in the currency's smallest unit
  total TEXT NOT NULL, -- as printed, with a dot
  currency TEXT NOT NULL,
  items TEXT NOT NULL, -- JSON
  created_at TEXT NOT NULL,
  UNIQUE (owner, file_hash)
);
