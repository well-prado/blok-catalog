INSERT INTO ai_video_posts (video_id, account_id, platform, status, post_id, error) VALUES (:video, :account, :platform, :status, :post, :error)
ON CONFLICT (video_id, account_id) DO UPDATE SET status = excluded.status, post_id = excluded.post_id, error = excluded.error
