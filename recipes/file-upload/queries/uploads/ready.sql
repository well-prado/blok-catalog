-- Marks the caller's upload ready once its object is in the bucket. Confirming again keeps it ready.
UPDATE uploads SET status = 'ready', ready_at = COALESCE(ready_at, CAST(CURRENT_TIMESTAMP AS TEXT))
WHERE id = :id AND owner_id = :owner
RETURNING id, filename, content_type AS "contentType", size, status, created_at AS "createdAt", ready_at AS "readyAt"
