-- Each user's webhook subscriptions: where to send and which event types ('["*"]' for every one).
CREATE TABLE webhook_endpoints (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  url TEXT NOT NULL,
  events TEXT NOT NULL,
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX webhook_endpoints_owner ON webhook_endpoints (owner_id, active);

-- One delivery per event and endpoint (id = <event id>.<endpoint id>, also the webhook-id the receiver dedupes by).
-- status: pending (to send, or to retry at next_at_ms) -> delivered | failed (attempts ran out). lease_until_ms is
-- db/claim@1's lease: one attempt at a time per delivery.
CREATE TABLE webhook_deliveries (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  endpoint_id TEXT NOT NULL REFERENCES webhook_endpoints (id),
  owner_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  url TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at_ms BIGINT NOT NULL,
  lease_until_ms BIGINT,
  last_status INTEGER,
  last_error TEXT,
  created_at TEXT NOT NULL,
  delivered_at TEXT
);
CREATE INDEX webhook_deliveries_owner ON webhook_deliveries (owner_id, created_at);
