UPDATE subscription_charges SET charge_id = :charge, status = :status, invoice_url = :invoiceUrl
WHERE subscription_id = :subscription AND due_date = :due
