-- The webhook each environment has at each service. A database copied for a preview brings production's rows, and the
-- preview reads only its own. secret_sealed is a crypto/encrypt@1 text; null for a service that gives no secret.
CREATE TABLE service_webhooks (
  environment TEXT NOT NULL,
  service TEXT NOT NULL,
  webhook_id TEXT NOT NULL,
  url TEXT NOT NULL,
  secret_sealed TEXT,
  checked_at TEXT NOT NULL,
  PRIMARY KEY (environment, service)
);
