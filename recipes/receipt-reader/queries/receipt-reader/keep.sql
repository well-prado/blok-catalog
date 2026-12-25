INSERT INTO receipts (id, owner, file_hash, merchant, tax_id, issued_on, category, total_cents, total, currency, items, created_at)
VALUES (:id, :owner, :hash, :merchant, :taxId, :date, :category, :cents, :total, :currency, :items, :now)
