SELECT id, merchant, tax_id AS "taxId", issued_on AS "date", category, total_cents AS "totalCents", currency, created_at AS "createdAt"
FROM receipts WHERE owner = :owner ORDER BY created_at DESC, id DESC LIMIT 200
