SELECT id, customer, billing_type AS "billingType", value_cents AS "valueCents", day_of_month AS "dayOfMonth", next_due AS "nextDue", status
FROM subscriptions WHERE id = :id AND owner_id = :owner
