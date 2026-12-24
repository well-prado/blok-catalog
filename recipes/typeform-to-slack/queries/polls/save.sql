INSERT INTO poll_cursors (source, cursor, updated_at)
VALUES (:source, :cursor, CAST(CURRENT_TIMESTAMP AS TEXT))
ON CONFLICT (source) DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at
