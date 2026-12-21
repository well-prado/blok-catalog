UPDATE privacy_center_requests SET status = 'cancelled', done_at = :now
WHERE subject = :subject AND kind = 'erase' AND status = 'scheduled'
