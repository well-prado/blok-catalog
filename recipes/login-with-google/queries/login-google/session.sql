-- A refresh token for @blok/auth's POST /auth/refresh, as auth/verify-credentials@1 writes one: only its SHA-256 is
-- kept, the session ends 30 days after sign-in (unix seconds).
INSERT INTO blok_auth_refresh_tokens (token_hash, family_id, user_id, expires_at, created_at)
VALUES (:hash, :family, :user, :now + 2592000, :now)
