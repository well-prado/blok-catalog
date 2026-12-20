UPDATE login_codes SET spent_at = :now WHERE id = :id AND spent_at IS NULL
