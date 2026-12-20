-- The payment's invoice, once: a payment confirmed again (a second webhook) finds its row and claims nothing.
INSERT INTO invoices (id, amount_cents, description, customer_name, customer_document, customer_email, status, created_at)
VALUES (:id, :amountCents, :description, :name, :document, :email, 'queued', CAST(CURRENT_TIMESTAMP AS TEXT))
ON CONFLICT (id) DO NOTHING
RETURNING id
