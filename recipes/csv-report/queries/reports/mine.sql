-- One report of the caller's: someone else's id reads as none (404). key is '' until the file is stored.
SELECT id, status, row_count AS "rowCount", COALESCE(object_key, '') AS "key", created_at AS "createdAt", ready_at AS "readyAt"
FROM reports WHERE id = :id AND owner_id = :owner
