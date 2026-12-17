SELECT due_date AS "dueDate", charge_id AS "chargeId", status, invoice_url AS "invoiceUrl"
FROM subscription_charges WHERE subscription_id = :id
ORDER BY due_date DESC
LIMIT 24
