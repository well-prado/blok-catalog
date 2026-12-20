-- Moves an order by Asaas's payment event. PAYMENT_RECEIVED or PAYMENT_CONFIRMED marks a pending order paid once (a
-- second delivery, or both events, find it paid and change nothing); PAYMENT_REFUNDED marks a paid one refunded;
-- PAYMENT_DELETED cancels a pending one. Any other event, or a charge this app did not make, changes nothing.
UPDATE pix_orders SET
  status = CASE
    WHEN :event IN ('PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED') THEN 'paid'
    WHEN :event = 'PAYMENT_REFUNDED' THEN 'refunded'
    ELSE 'canceled'
    END,
  paid_at = CASE WHEN :event IN ('PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED') THEN CAST(CURRENT_TIMESTAMP AS TEXT) ELSE paid_at END
WHERE charge_id = :charge AND (
  (:event IN ('PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED') AND status = 'pending')
  OR (:event = 'PAYMENT_REFUNDED' AND status = 'paid')
  OR (:event = 'PAYMENT_DELETED' AND status = 'pending'))
RETURNING id, status
