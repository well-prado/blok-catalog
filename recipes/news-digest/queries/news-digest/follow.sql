INSERT INTO digest_feeds (id, url, created_at) VALUES (:id, :url, :now) ON CONFLICT (url) DO UPDATE SET url = excluded.url RETURNING id, url
