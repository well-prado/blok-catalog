INSERT INTO contact_messages (id, name, email, subject, message, ip, status, created_at)
VALUES (:id, :name, :email, :subject, :message, :ip, 'received', CAST(CURRENT_TIMESTAMP AS TEXT))
