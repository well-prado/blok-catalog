-- Always one row: its fields are null until this environment has a webhook there.
SELECT w.webhook_id, w.url, w.secret_sealed
FROM (SELECT 1 AS one) here
LEFT JOIN service_webhooks w ON w.environment = :environment AND w.service = :service
