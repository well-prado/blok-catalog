-- privacy_center_requests_open_erase refuses a second open erasure (sql_constraint_failed).
INSERT INTO privacy_center_requests (id, subject, kind, status, created_at, due_at)
VALUES (:id, :subject, 'erase', 'scheduled', :now, :due)
