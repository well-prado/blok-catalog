SELECT id, status, COALESCE(error, '') AS error FROM agent_conversations WHERE id = :id AND owner = :owner
