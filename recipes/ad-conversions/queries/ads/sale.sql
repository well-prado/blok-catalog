SELECT event_id AS "eventId", event, value_cents AS "valueCents", currency, event_time AS "eventTime",
  email_hash AS "emailHash", phone_hash AS "phoneHash", phone_digits_hash AS "phoneDigitsHash", ip,
  user_agent AS "userAgent", event_source_url AS "eventSourceUrl", ga_client_id AS "gaClientId", fbc, fbp, fbclid,
  gclid, gbraid, wbraid, ttclid, ttp, created_at AS "createdAt"
FROM ad_sales WHERE event_id = :eventId
