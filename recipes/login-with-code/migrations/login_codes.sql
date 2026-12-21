-- One row per code sent. hash is otp/code@1's HMAC of "<email>:<code>" under the otp connection's secret: the code
-- itself is never stored. A newer code for the same e-mail spends the older ones; a code works once, until
-- expires_at (ISO 8601, UTC).
CREATE TABLE login_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  spent_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX login_codes_by_email ON login_codes (email, spent_at);
