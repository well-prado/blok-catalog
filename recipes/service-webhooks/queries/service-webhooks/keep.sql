INSERT INTO service_webhooks (environment, service, webhook_id, url, secret_sealed, checked_at)
VALUES (:environment, :service, :webhookId, :url, :secretSealed, :now)
ON CONFLICT (environment, service) DO UPDATE SET
  webhook_id = excluded.webhook_id, url = excluded.url, checked_at = excluded.checked_at,
  secret_sealed = COALESCE(excluded.secret_sealed, service_webhooks.secret_sealed)
