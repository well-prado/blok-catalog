CREATE TABLE ai_videos (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  hook TEXT NOT NULL UNIQUE, -- a secret of its own in the address fal answers to: fal signs every customer's webhooks alike
  prompt TEXT NOT NULL,
  caption TEXT NOT NULL,
  posts TEXT NOT NULL, -- where it goes, as JSON
  status TEXT NOT NULL CHECK (status IN ('making', 'ready', 'failed')),
  url TEXT,
  error TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE ai_video_posts (
  video_id TEXT NOT NULL REFERENCES ai_videos (id),
  account_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL, -- Blotato has it (created), may have it (maybe_created), or refused it (failed)
  post_id TEXT,
  error TEXT,
  PRIMARY KEY (video_id, account_id)
);
