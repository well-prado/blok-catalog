-- The attempt starts: counted before anything is sent, so a crash mid-send still counts it.
UPDATE webhook_deliveries SET attempts = attempts + 1 WHERE id = :id AND status = 'pending'
RETURNING attempts
