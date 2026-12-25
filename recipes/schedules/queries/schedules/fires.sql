SELECT f.at_ms AS "atMs", f.data FROM schedule_fires f JOIN schedules s ON s.id = f.schedule_id
WHERE f.schedule_id = :id AND s.owner_id = :owner ORDER BY f.at_ms DESC LIMIT 100
