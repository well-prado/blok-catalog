-- Only the first answer counts: fal may send one again.
UPDATE ai_videos SET status = 'ready', url = :url WHERE hook = :hook AND status = 'making' RETURNING id, caption, posts, url
