INSERT INTO reports (id, owner_id, status, created_at) VALUES (:id, :owner, 'queued', CAST(CURRENT_TIMESTAMP AS TEXT))
