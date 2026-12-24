INSERT INTO schedule_fires (schedule_id, at_ms, data) VALUES (:schedule, :at, :data)
ON CONFLICT (schedule_id, at_ms) DO NOTHING
