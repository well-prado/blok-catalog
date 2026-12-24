SELECT account_id AS "accountId", platform, status, post_id AS "postId", error FROM ai_video_posts WHERE video_id = :id ORDER BY account_id
