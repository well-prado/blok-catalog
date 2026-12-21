UPDATE privacy_center_requests SET status = 'done', done_at = :now, receipt_id = :receipt
WHERE id = :id AND status = 'erasing'
