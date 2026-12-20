INSERT INTO pix_customers (owner_id, document, customer_id) VALUES (:owner, :document, :customer)
ON CONFLICT (owner_id, document) DO NOTHING
