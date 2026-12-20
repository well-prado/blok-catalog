-- One row per file a signed-in user uploads straight to the bucket. size is declared up front; status: pending (an
-- upload URL was handed out) -> ready (the object is in the bucket with exactly that many bytes). object_key is where
-- it lives, uploads/<owner>/<id>: never a name from the request.
CREATE TABLE uploads (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'ready')),
  created_at TEXT NOT NULL,
  ready_at TEXT
);
CREATE INDEX uploads_by_owner ON uploads (owner_id, created_at);
