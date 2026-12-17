-- Creates the subscription, first charge due today, or changes the plan of the caller's own active one (its next
-- due date stays). Another owner's id changes nothing and returns no row.
INSERT INTO subscriptions (id, owner_id, customer, billing_type, value_cents, day_of_month, next_due, status, created_at)
VALUES (:id, :owner, :customer, :billingType, :valueCents, :dayOfMonth, CAST(CURRENT_DATE AS TEXT), 'active', CAST(CURRENT_TIMESTAMP AS TEXT))
ON CONFLICT (id) DO UPDATE SET
  customer = excluded.customer,
  billing_type = excluded.billing_type,
  value_cents = excluded.value_cents,
  day_of_month = excluded.day_of_month
WHERE subscriptions.owner_id = excluded.owner_id AND subscriptions.status = 'active'
RETURNING id, customer, billing_type AS "billingType", value_cents AS "valueCents", day_of_month AS "dayOfMonth", next_due AS "nextDue", status
