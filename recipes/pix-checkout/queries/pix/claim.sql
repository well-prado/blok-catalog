-- Claims the order before anything is sent to Asaas: an order id used before breaks the primary key
-- (sql_constraint_failed, the route's 409). Answers the value in reais, as Asaas takes it.
INSERT INTO pix_orders (id, owner_id, amount_cents, description, status, created_at)
VALUES (:id, :owner, :amountCents, :description, 'creating', CAST(CURRENT_TIMESTAMP AS TEXT))
RETURNING CAST(amount_cents AS DOUBLE PRECISION) / 100 AS value
