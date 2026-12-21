-- The user's last 50 requests, newest first.
SELECT id, kind, status, created_at AS "createdAt", due_at AS "dueAt", expires_at AS "expiresAt",
       done_at AS "doneAt"
FROM privacy_center_requests
WHERE subject = :subject
ORDER BY created_at DESC, id DESC
LIMIT 50
