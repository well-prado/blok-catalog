SELECT id, url, events, description, created_at AS "createdAt"
FROM webhook_endpoints WHERE owner_id = :owner AND active = 1
ORDER BY created_at
