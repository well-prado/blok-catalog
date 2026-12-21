-- The account's e-mail, which the privacy map matches sign-in codes and links by ('' when the
-- subject has no @blok/auth user: it matches nothing).
SELECT COALESCE((SELECT email FROM blok_auth_users WHERE id = :subject), '') AS email
