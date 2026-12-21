-- The queued job takes the erasure only while it is still scheduled: a cancelled one claims no row.
UPDATE privacy_center_requests SET status = 'erasing'
WHERE id = :id AND kind = 'erase' AND status = 'scheduled'
RETURNING id, subject
