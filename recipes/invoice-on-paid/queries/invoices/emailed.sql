UPDATE invoices SET emailed_at = CAST(CURRENT_TIMESTAMP AS TEXT) WHERE id = :id AND emailed_at IS NULL
