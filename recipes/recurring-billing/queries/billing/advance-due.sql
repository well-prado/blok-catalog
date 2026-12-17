-- Moves each due subscription to the same day next month, in SQL that SQLite and Postgres both run (YYYY-MM-DD text).
-- One a month or more behind is due again at the next sweep, until it catches up.
UPDATE subscriptions SET next_due =
  CAST(CAST(substr(next_due, 1, 4) AS INTEGER) + CASE WHEN substr(next_due, 6, 2) = '12' THEN 1 ELSE 0 END AS TEXT)
  || '-' || CASE WHEN CAST(substr(next_due, 6, 2) AS INTEGER) % 12 + 1 < 10 THEN '0' ELSE '' END
  || CAST(CAST(substr(next_due, 6, 2) AS INTEGER) % 12 + 1 AS TEXT)
  || '-' || CASE WHEN day_of_month < 10 THEN '0' ELSE '' END || CAST(day_of_month AS TEXT)
WHERE status = 'active' AND next_due <= CAST(CURRENT_DATE AS TEXT)
