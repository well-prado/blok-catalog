INSERT INTO ad_deliveries (event_id, provider, status, updated_at)
VALUES (:eventId, :provider, 'queued', CAST(CURRENT_TIMESTAMP AS TEXT))
ON CONFLICT (event_id, provider) DO NOTHING
