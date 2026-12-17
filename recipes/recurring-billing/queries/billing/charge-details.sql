SELECT s.customer, s.billing_type, CAST(s.value_cents AS DOUBLE PRECISION) / 100 AS value, c.due_date
FROM subscription_charges c JOIN subscriptions s ON s.id = c.subscription_id
WHERE c.subscription_id = :subscription AND c.due_date = :due
