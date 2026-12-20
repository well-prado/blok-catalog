-- Makes the @blok/auth user when the link made a new one. password_hash 'passwordless' matches no password, so
-- /auth/login refuses it. A user who exists already is left as it is.
INSERT INTO blok_auth_users (id, email, password_hash, adapter, created_at)
VALUES (:id, :email, 'passwordless', 'sql', :now)
ON CONFLICT DO NOTHING
