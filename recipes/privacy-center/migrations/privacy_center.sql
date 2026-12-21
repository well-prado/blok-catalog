-- privacy-center: the signed-in user's privacy page on @blok/privacy (consents, export, erasure).

-- The purposes the app asks consent for. The page lists them with the user's latest decision
-- (blok_privacy_consents, @blok/privacy); a consent is recorded under the terms_version here,
-- never one the browser sends. Change the list with a migration of your own.
CREATE TABLE privacy_center_purposes (
  purpose TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 100
);
INSERT INTO privacy_center_purposes (purpose, title, description, terms_version, position) VALUES
  ('marketing.email', 'Marketing e-mails', 'News, offers and product tips by e-mail.', '2026-01', 10),
  ('analytics', 'Product analytics', 'How you use the app, to improve it. Never sold or shared.', '2026-01', 20),
  ('partners', 'Partner offers', 'Offers from selected partners, sent by us.', '2026-01', 30);

-- One row of settings: how many days an erasure waits before it runs (the user can cancel it
-- until then). Change it with a migration of your own (UPDATE privacy_center_settings ...).
CREATE TABLE privacy_center_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  erase_grace_days INTEGER NOT NULL CHECK (erase_grace_days >= 0),
  export_valid_days INTEGER NOT NULL CHECK (export_valid_days >= 1)
);
INSERT INTO privacy_center_settings (id, erase_grace_days, export_valid_days) VALUES (1, 7, 7);

-- The user's requests, newest first on the page.
-- export: ready -> its download link works until expires_at.
-- erase: scheduled -> erasing (the queued job claimed it at due_at) -> done (receipt_id is the
--   blok_privacy_requests row), or scheduled -> cancelled by the user.
CREATE TABLE privacy_center_requests (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('export', 'erase')),
  status TEXT NOT NULL CHECK (status IN ('ready', 'scheduled', 'erasing', 'done', 'cancelled')),
  created_at TEXT NOT NULL,
  due_at TEXT,
  expires_at TEXT,
  done_at TEXT,
  receipt_id TEXT
);
CREATE INDEX privacy_center_requests_subject ON privacy_center_requests (subject, created_at);
-- At most one open erasure per user.
CREATE UNIQUE INDEX privacy_center_requests_open_erase ON privacy_center_requests (subject)
  WHERE kind = 'erase' AND status IN ('scheduled', 'erasing');

-- The privacy map (@blok/privacy): what an export shows and an erasure does for @blok/auth's
-- tables and this recipe's. Add a row for every table of your own that holds a user's data.
-- The requests stay, unlinked from the user (their subject becomes erased_<hex>), so the job can
-- mark the erasure done and the operator sees what was asked; blok_privacy_requests holds the receipt.
INSERT INTO blok_privacy_map (table_name, subject_column, subject_key, action, anonymize_json, export_columns_json, position, note) VALUES
  ('privacy_center_requests', 'subject', 'subject', 'anonymize', '{"subject":"$pseudonym"}', '["id","kind","status","created_at","due_at","expires_at","done_at"]', 900, 'privacy requests (privacy-center)');
INSERT INTO blok_privacy_map (table_name, subject_column, subject_key, action, export_columns_json, position, note) VALUES
  ('blok_auth_refresh_tokens', 'user_id', 'subject', 'delete', '["created_at","expires_at","used_at","revoked_at"]', 910, 'sessions (@blok/auth)'),
  ('blok_auth_api_keys', 'user_id', 'subject', 'delete', '["id","name","prefix","scopes","created_at","expires_at","last_used_at","revoked_at"]', 920, 'API keys (@blok/auth)'),
  ('blok_auth_totp', 'user_id', 'subject', 'delete', '["confirmed_at","created_at"]', 930, 'two-factor sign-in (@blok/auth)'),
  ('blok_auth_codes', 'email', 'email', 'delete', '["created_at","used_at"]', 940, 'sign-in codes (@blok/auth)'),
  ('blok_auth_magic_links', 'email', 'email', 'delete', '["created_at","used_at"]', 950, 'sign-in links (@blok/auth)'),
  ('blok_auth_users', 'id', 'subject', 'delete', '["id","email","created_at"]', 990, 'the account (@blok/auth)');
