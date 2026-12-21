-- Links the provider account to the user the session was opened for; a later sign-in updates its e-mail and time.
INSERT INTO user_identities (issuer, subject, user_id, email, created_at, last_login_at)
VALUES (:issuer, :subject, :userId, :email, :now, :now)
ON CONFLICT (issuer, subject) DO UPDATE SET user_id = excluded.user_id, email = excluded.email, last_login_at = excluded.last_login_at
