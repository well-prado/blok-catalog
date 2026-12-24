INSERT INTO schedules (id, owner_id, name, cron, timezone, missed, data, due_ms, created_at)
VALUES (:id, :owner, :name, :cron, :timezone, :missed, :data, :due, CAST(CURRENT_TIMESTAMP AS TEXT))
RETURNING id, name, cron, timezone, missed, data, active, due_ms AS "dueMs", error
