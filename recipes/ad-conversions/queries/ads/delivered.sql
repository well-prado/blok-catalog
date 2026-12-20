UPDATE ad_deliveries SET status = :status, detail = :detail, updated_at = CAST(CURRENT_TIMESTAMP AS TEXT)
WHERE event_id = :eventId AND provider = :provider AND status = 'queued'
