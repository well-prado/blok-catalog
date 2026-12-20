-- The undo of "running" when the build failed for good.
UPDATE reports SET status = 'failed' WHERE id = :id AND status = 'running'
