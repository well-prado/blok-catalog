-- What the report exports: the owner's rows, oldest first. Point it at your own table; keep the owner filter. It
-- reads one row more than csv/write@1 takes (10,000), so a larger export fails with too_large instead of being cut.
SELECT occurred_at AS "date", description, category, amount_cents AS "amountCents"
FROM entries WHERE owner_id = :owner
ORDER BY occurred_at, id
LIMIT 10001
