UPDATE reports SET status = 'running' WHERE id = :id AND status IN ('queued', 'running')
