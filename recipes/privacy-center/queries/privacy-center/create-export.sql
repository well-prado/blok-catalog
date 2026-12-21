INSERT INTO privacy_center_requests (id, subject, kind, status, created_at, expires_at)
VALUES (:id, :subject, 'export', 'ready', :now, :expires)
