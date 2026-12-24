DELETE FROM schedules WHERE id = :id AND owner_id = :owner RETURNING id
