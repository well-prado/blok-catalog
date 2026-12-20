INSERT INTO webhook_endpoints (id, owner_id, url, events, description, created_at)
VALUES (:id, :owner, :url, :events, :description, CAST(CURRENT_TIMESTAMP AS TEXT))
RETURNING id, url, events, description, created_at AS "createdAt"
