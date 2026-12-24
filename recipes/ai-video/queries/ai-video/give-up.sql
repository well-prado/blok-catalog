UPDATE ai_videos SET status = 'failed', error = :error WHERE id = :id AND status = 'making'
