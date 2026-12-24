INSERT INTO agent_notes (id, owner, body, created_at) SELECT :id, :owner, :body, :now WHERE :body IS NOT NULL
ON CONFLICT (id) DO NOTHING
