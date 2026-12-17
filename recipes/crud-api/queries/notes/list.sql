SELECT id, title, body, updated_at FROM notes WHERE owner_id = :owner ORDER BY updated_at DESC, id LIMIT 100
