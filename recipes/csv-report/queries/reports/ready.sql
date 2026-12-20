UPDATE reports SET status = 'ready', row_count = :rowCount, object_key = :key, ready_at = CAST(CURRENT_TIMESTAMP AS TEXT)
WHERE id = :id AND status = 'running'
