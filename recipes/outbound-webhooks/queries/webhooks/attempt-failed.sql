-- A failed attempt: after the last one (6) the delivery is failed; before, it is due again after a backoff of
-- 30 s, 2 min, 10 min, 1 h, then 6 h, answered as `delay` for the next job. The lease is let go either way.
UPDATE webhook_deliveries SET
  status = CASE WHEN attempts >= 6 THEN 'failed' ELSE 'pending' END,
  last_error = :error,
  lease_until_ms = NULL
WHERE id = :id AND status = 'pending'
RETURNING status, attempts,
  CASE attempts WHEN 1 THEN '30s' WHEN 2 THEN '2m' WHEN 3 THEN '10m' WHEN 4 THEN '1h' ELSE '6h' END AS delay
