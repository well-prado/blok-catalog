SELECT body, created_at FROM agent_notes WHERE owner = :owner ORDER BY created_at DESC LIMIT 50
