-- The @blok/auth user of this e-mail, made on the first sign-in. password_hash 'passwordless' matches no password,
-- so /auth/login refuses it until the app lets the user set one; a user who has a password keeps it.
INSERT INTO blok_auth_users (id, email, password_hash, adapter, created_at)
VALUES (:id, :email, 'passwordless', 'sql', :now)
ON CONFLICT (email) DO UPDATE SET email = excluded.email
RETURNING id, email
