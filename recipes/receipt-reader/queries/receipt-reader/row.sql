SELECT COALESCE(issued_on, '') AS "date", merchant, COALESCE(tax_id, '') AS "taxId", category, CAST(total AS DOUBLE PRECISION) AS total, currency, owner
FROM receipts WHERE id = :id
