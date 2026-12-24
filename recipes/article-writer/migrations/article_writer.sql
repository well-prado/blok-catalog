CREATE TABLE articles (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  subject TEXT NOT NULL,
  notes TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('writing', 'draft', 'failed')),
  title TEXT,
  cover_id INTEGER, -- WordPress's id of the cover
  post_id INTEGER, -- WordPress's id of the draft
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
