SELECT id, name, cron, timezone, missed, data, active, due_ms AS "dueMs", error
FROM schedules WHERE owner_id = :owner ORDER BY created_at DESC, id LIMIT 200
