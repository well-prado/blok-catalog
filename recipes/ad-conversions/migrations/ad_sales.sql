-- Each sale reported to the ad platforms, keyed by its event id (the same id the browser pixel sends, so each
-- platform drops the second of the two). The buyer's e-mail and phone are kept only as SHA-256 of their normalized
-- forms: phone_hash of +E.164 (Google, GA4, TikTok), phone_digits_hash of the digits without + (Meta's form).
CREATE TABLE ad_sales (
  event_id TEXT PRIMARY KEY,
  event TEXT NOT NULL,
  value_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  event_time BIGINT NOT NULL,
  email_hash TEXT,
  phone_hash TEXT,
  phone_digits_hash TEXT,
  ip TEXT,
  user_agent TEXT,
  event_source_url TEXT,
  ga_client_id TEXT,
  fbc TEXT,
  fbp TEXT,
  fbclid TEXT,
  gclid TEXT,
  gbraid TEXT,
  wbraid TEXT,
  ttclid TEXT,
  ttp TEXT,
  created_at TEXT NOT NULL
);

-- One row per sale and ad platform it is sent to: queued, then sent (detail: the platform's answer) or failed
-- (detail: the error), each from its own queue.
CREATE TABLE ad_deliveries (
  event_id TEXT NOT NULL REFERENCES ad_sales (event_id),
  provider TEXT NOT NULL CHECK (provider IN ('meta', 'google-ads', 'ga4', 'tiktok')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed')),
  detail TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (event_id, provider)
);
