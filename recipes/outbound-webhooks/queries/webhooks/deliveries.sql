-- The owner's delivery history, newest first; one endpoint's when :endpoint is not empty.
SELECT id, event_id AS "eventId", endpoint_id AS "endpointId", event_type AS "eventType", url, status, attempts,
  last_status AS "lastStatus", last_error AS "lastError", created_at AS "createdAt", delivered_at AS "deliveredAt"
FROM webhook_deliveries
WHERE owner_id = :owner AND (:endpoint IS NULL OR :endpoint = '' OR endpoint_id = :endpoint)
ORDER BY created_at DESC, id
LIMIT 100
