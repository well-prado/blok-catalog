-- Always one row: id and status are null when the user has no erasure waiting (scheduled) or
-- running (erasing).
SELECT (SELECT id FROM privacy_center_requests
        WHERE subject = :subject AND kind = 'erase' AND status IN ('scheduled', 'erasing') LIMIT 1) AS id,
       (SELECT status FROM privacy_center_requests
        WHERE subject = :subject AND kind = 'erase' AND status IN ('scheduled', 'erasing') LIMIT 1) AS status
