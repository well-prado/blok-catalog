CREATE TABLE digest_feeds (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

-- One row per story, whichever feeds carry it. sent_at is when a digest covered it.
CREATE TABLE digest_items (
  id TEXT PRIMARY KEY, -- its link, else the feed's own id for it
  feed TEXT NOT NULL,
  title TEXT NOT NULL,
  link TEXT,
  summary TEXT NOT NULL,
  added_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX digest_items_waiting ON digest_items (added_at) WHERE sent_at IS NULL;
