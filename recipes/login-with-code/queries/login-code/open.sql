-- The e-mail's code that still works, as one row always: id and hash are '' when there is none, which
-- crypto/hmac-verify@1 answers as not valid, so "no code" and "a wrong code" look the same to the caller.
SELECT COALESCE(MAX(id), '') AS id, COALESCE(MAX(hash), '') AS hash
FROM login_codes WHERE email = :email AND spent_at IS NULL AND expires_at > :now
