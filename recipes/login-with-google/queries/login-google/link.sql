-- Links the provider account to a user and answers that user's id: the user it was linked to before; else the user
-- who already has this (verified) e-mail, as a password or a code sign-in made it; else :newId, a new user.
INSERT INTO user_identities (issuer, subject, user_id, email, created_at, last_login_at)
SELECT :issuer, :subject, COALESCE((SELECT id FROM blok_auth_users WHERE email = :email), :newId), :email, :now, :now
WHERE true
ON CONFLICT (issuer, subject) DO UPDATE SET email = excluded.email, last_login_at = excluded.last_login_at
RETURNING user_id AS "userId"
