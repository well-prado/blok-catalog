-- The sale, once: the same event id again changes nothing (rowsAffected 0). A hash is kept only when its value was
-- given (an absent e-mail or a phone that does not parse is NULL, never the hash of an empty text).
INSERT INTO ad_sales (event_id, event, value_cents, currency, event_time, email_hash, phone_hash, phone_digits_hash,
  ip, user_agent, event_source_url, ga_client_id, fbc, fbp, fbclid, gclid, gbraid, wbraid, ttclid, ttp, created_at)
VALUES (:eventId, :event, :valueCents, :currency, :eventTime,
  CASE WHEN :email IS NULL THEN NULL ELSE :emailHash END,
  CASE WHEN :phoneValid THEN :phoneHash ELSE NULL END,
  CASE WHEN :phoneValid THEN :phoneDigitsHash ELSE NULL END,
  :ip, :userAgent, :eventSourceUrl, :gaClientId, :fbc, :fbp, :fbclid, :gclid, :gbraid, :wbraid, :ttclid, :ttp,
  CAST(CURRENT_TIMESTAMP AS TEXT))
ON CONFLICT (event_id) DO NOTHING
