-- The tables @blok/auth creates on first use, made here too so the sign-in can write them before the block's nodes
-- ever ran. IF NOT EXISTS keeps either order; keep them the same as the block's own.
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

-- Which provider account signs in as which user: (issuer, subject) is the provider's stable id, never the e-mail.
CREATE TABLE IF NOT EXISTS user_identities (
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL,
  PRIMARY KEY (issuer, subject)
);
CREATE INDEX IF NOT EXISTS user_identities_by_user ON user_identities (user_id);

-- One row per sign-in started: the state the provider sends back, and the nonce and PKCE verifier the callback needs.
-- The callback deletes it; one that never came back is useless after expires_at (ISO 8601, UTC).
CREATE TABLE oidc_flows (
  state TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
