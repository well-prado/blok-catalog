-- A new code for an e-mail spends the ones sent before it: only the latest works.
UPDATE login_codes SET spent_at = :now WHERE email = :email AND spent_at IS NULL
