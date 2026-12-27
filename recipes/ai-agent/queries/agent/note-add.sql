INSERT INTO agent_notes (id, owner, body, created_at) VALUES (:id, :owner, :body, :now)
ON CONFLICT (id) DO NOTHING
