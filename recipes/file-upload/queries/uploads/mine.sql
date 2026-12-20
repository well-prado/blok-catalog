-- One upload of the caller's: someone else's id reads as none (404).
SELECT id, object_key AS "key", filename, content_type AS "contentType", size, status, created_at AS "createdAt",
  ready_at AS "readyAt"
FROM uploads WHERE id = :id AND owner_id = :owner
