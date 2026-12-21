-- The user's own export request: another user's id reads no row (the route's 404). ISO 8601 UTC
-- times compare as text.
SELECT id, CASE WHEN expires_at > :now THEN 0 ELSE 1 END AS expired
FROM privacy_center_requests
WHERE id = :id AND subject = :subject AND kind = 'export'
