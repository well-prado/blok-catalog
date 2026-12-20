-- One delivery per active endpoint of the owner subscribed to the event type (events is a JSON list of types, or
-- ["*"]). An event emitted twice with the same id makes no second delivery.
INSERT INTO webhook_deliveries (id, event_id, endpoint_id, owner_id, event_type, url, payload, status, next_at_ms, created_at)
SELECT :eventId || '.' || e.id, :eventId, e.id, e.owner_id, :type, e.url, :payload, 'pending', :nowMs, CAST(CURRENT_TIMESTAMP AS TEXT)
FROM webhook_endpoints e
WHERE e.owner_id = :owner AND e.active = 1
  AND (e.events LIKE '%"*"%' OR e.events LIKE '%"' || :type || '"%')
ON CONFLICT (id) DO NOTHING
RETURNING id
