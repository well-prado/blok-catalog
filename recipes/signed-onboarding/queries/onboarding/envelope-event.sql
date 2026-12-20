-- Moves a sent onboarding by Clicksign's webhook event: close or auto_close (every signer signed) -> signed and the
-- account active; refusal -> declined; deadline -> expired; cancel -> canceled. Other events (sign, one signer of
-- several) and envelopes this app did not send change nothing.
UPDATE onboardings SET
  status = CASE
    WHEN :event IN ('close', 'auto_close') THEN 'signed'
    WHEN :event = 'refusal' THEN 'declined'
    WHEN :event = 'deadline' THEN 'expired'
    WHEN :event = 'cancel' THEN 'canceled'
    END,
  account_status = CASE WHEN :event IN ('close', 'auto_close') THEN 'active' ELSE account_status END,
  signed_at = CASE WHEN :event IN ('close', 'auto_close') THEN CAST(CURRENT_TIMESTAMP AS TEXT) ELSE signed_at END
WHERE envelope_id = :envelope AND status = 'sent'
  AND :event IN ('close', 'auto_close', 'refusal', 'deadline', 'cancel')
RETURNING id, status, account_status AS "accountStatus"
