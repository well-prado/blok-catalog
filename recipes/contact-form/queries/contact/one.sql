SELECT id, name, email, subject, message, ip, status, created_at AS "createdAt"
FROM contact_messages WHERE id = :id
