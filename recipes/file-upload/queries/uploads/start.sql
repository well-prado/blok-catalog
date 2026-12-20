INSERT INTO uploads (id, owner_id, object_key, filename, content_type, size, status, created_at)
VALUES (:id, :owner, :key, :filename, :contentType, :size, 'pending', CAST(CURRENT_TIMESTAMP AS TEXT))
