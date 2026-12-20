UPDATE invoices SET status = 'gave_up' WHERE id = :id AND status = 'processing'
