UPDATE webhook_deliveries SET status = 'delivered', last_status = :status, last_error = NULL, lease_until_ms = NULL,
  delivered_at = CAST(CURRENT_TIMESTAMP AS TEXT)
WHERE id = :id AND status = 'pending'
