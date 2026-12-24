INSERT INTO digest_items (id, feed, title, link, summary, added_at) VALUES (:id, :feed, :title, :link, :summary, :now) ON CONFLICT (id) DO NOTHING
