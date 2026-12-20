-- The tables @blok/auth creates on first use, made here too so the sign-in by code can write them before the block's
-- nodes ever ran. IF NOT EXISTS keeps either order; keep them the same as the block's own.
CREATE TABLE IF NOT EXISTS blok_auth_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  adapter TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS blok_auth_refresh_tokens (
  token_hash TEXT PRIMARY KEY,
  family_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  revoked_at BIGINT,
  created_at BIGINT NOT NULL
);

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
