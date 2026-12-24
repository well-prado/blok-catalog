-- Up to 500 schedules whose time came, held until the sweep's transaction ends. Another replica that wants the same
-- rows waits, and then finds them moved.
UPDATE schedules SET error = NULL
WHERE id IN (SELECT id FROM schedules WHERE active = 1 AND due_ms <= :now ORDER BY due_ms LIMIT 500)
  AND active = 1 AND due_ms <= :now
RETURNING id, cron, timezone, missed, data, due_ms AS "dueMs"
