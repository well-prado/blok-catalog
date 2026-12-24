-- The next time is counted from now: what a paused schedule missed does not fire.
UPDATE schedules SET name = :name, cron = :cron, timezone = :timezone, missed = :missed, data = :data,
  active = CASE WHEN :active THEN 1 ELSE 0 END, due_ms = :due, error = NULL
WHERE id = :id AND owner_id = :owner
RETURNING id, name, cron, timezone, missed, data, active, due_ms AS "dueMs", error
