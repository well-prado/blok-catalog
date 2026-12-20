-- Whether the sale carries a Google Ads click id (gclid, gbraid or wbraid): 1 or 0, the same on SQLite and Postgres.
SELECT CASE WHEN gclid IS NOT NULL OR gbraid IS NOT NULL OR wbraid IS NOT NULL THEN 1 ELSE 0 END AS "googleClick"
FROM ad_sales WHERE event_id = :eventId
