-- Claims every active subscription due today or before: one charge row per due date, so a due date is claimed once.
INSERT INTO subscription_charges (subscription_id, due_date, status)
SELECT id, next_due, 'CLAIMED' FROM subscriptions
WHERE status = 'active' AND next_due <= CAST(CURRENT_DATE AS TEXT)
ON CONFLICT (subscription_id, due_date) DO NOTHING
RETURNING subscription_id, due_date
