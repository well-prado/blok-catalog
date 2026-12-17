-- Create or replace; a note another user owns is left alone, so the step's expect: 1 fails.
INSERT INTO notes (id, owner_id, title, body, updated_at)
VALUES (:id, :owner, :title, COALESCE(:body, ''), CAST(CURRENT_TIMESTAMP AS TEXT))
ON CONFLICT (id) DO UPDATE SET title = excluded.title, body = excluded.body, updated_at = excluded.updated_at
WHERE notes.owner_id = excluded.owner_id
RETURNING id, title, body, updated_at
